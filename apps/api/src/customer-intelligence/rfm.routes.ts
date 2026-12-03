import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireEntitlement } from '../entitlements/entitlement-enforcement';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isCustomerIntelligenceEnabled } from './rfm-flag';
import { RfmConfigService } from './rfm-config.service';
import { RFM_SEGMENTS } from './rfm';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CONT-04: RFM configuration and segment evaluation for a business's own customers. A generic 404 unless CUSTOMER_INTELLIGENCE_ENABLED is exactly "true"
 * (before authentication). Reading needs `loyalty:accounts:view`; changing configuration needs `rewards:manage`; both need business-wide access, so a
 * cashier token never reaches these. Evaluation reads confirmed purchases only and writes nothing. Responses are not cacheable.
 */
export const rfmRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isCustomerIntelligenceEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
rfmRoutes.use('*', gate, authenticate, resolveTenantContext, requireEntitlement('segments_rfm'));

const configBody = z.strictObject({ config: z.record(z.string(), z.unknown()) });
const confirmBody = z.strictObject({ confirm: z.literal(true) });
const segmentsQuery = z.strictObject({ segment: z.enum(RFM_SEGMENTS).optional(), limit: z.coerce.number().int().min(1).max(100).optional() });

async function withService<T>(c: Context<Env>, fn: (s: RfmConfigService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new RfmConfigService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}
const idParam = (c: Context<Env>) => {
  const parsed = z.uuid().safeParse(c.req.param('id'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};
const audit = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'business_rfm_config', entityId });

rfmRoutes.get('/rfm/configs', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'))));
});

rfmRoutes.post('/rfm/configs', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, configBody);
  return withService(c, async (s) => {
    const row = await s.createDraft(c.get('businessId'), c.get('userId'), body.config);
    audit(c, 'customer_intelligence.rfm_config_created', row.id);
    return ok(c, row, 201);
  });
});

rfmRoutes.post('/rfm/configs/:id/activate', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  return withService(c, async (s) => {
    const row = await s.activate(c.get('businessId'), id);
    audit(c, 'customer_intelligence.rfm_config_activated', id);
    return ok(c, row);
  });
});

rfmRoutes.post('/rfm/configs/:id/archive', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  return withService(c, async (s) => {
    const row = await s.archive(c.get('businessId'), id);
    audit(c, 'customer_intelligence.rfm_config_archived', id);
    return ok(c, row);
  });
});

/** Distribution for a candidate configuration, without storing it. */
rfmRoutes.post('/rfm/preview', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, configBody);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, (await s.evaluate(c.get('businessId'), body.config, new Date())).distribution));
});

/** Distribution (and, optionally, members of one segment) under the ACTIVE configuration. */
rfmRoutes.get('/rfm/segments', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const parsed = segmentsQuery.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR', parsed.error.issues);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => {
    const { distribution, customers } = await s.evaluateActive(c.get('businessId'), new Date());
    const members = parsed.data.segment ? customers.filter((m) => m.result.segment === parsed.data.segment).slice(0, parsed.data.limit ?? 50) : [];
    return ok(c, { distribution, members });
  });
});
