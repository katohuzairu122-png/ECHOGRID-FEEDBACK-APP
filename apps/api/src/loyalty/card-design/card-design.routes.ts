import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../../config/env';
import { createDb } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requirePermission } from '../../middleware/require-permission';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import type { AuditVariables } from '../../middleware/audit';
import { parseJsonBody } from '../../lib/validate';
import { ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { isCardDesignsEnabled } from './card-design-flag';
import { LoyaltyCardDesignService } from './card-design.service';
import { listStarterCardDesigns } from './card-design-starters';
import { previewCardDesign } from './card-design-preview';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CCP-04: staff management of loyalty card designs (visual configuration only). Every path is a generic 404 unless CARD_DESIGNS_ENABLED is exactly
 * "true" (gate before authentication). Business owners/managers with `rewards:manage` write; `loyalty:view` reads. Cashier tokens are on no
 * allow-list for these paths (business-wide access is required).
 */
export const cardDesignRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isCardDesignsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
cardDesignRoutes.use('*', gate, authenticate, resolveTenantContext);

const idParam = (c: Context<Env>, name: string) => {
  const parsed = z.uuid().safeParse(c.req.param(name));
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};
const bodySchema = z.object({ design: z.record(z.string(), z.unknown()) }).strict();

async function withService<T>(c: Context<Env>, fn: (s: LoyaltyCardDesignService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new LoyaltyCardDesignService(db)); } finally { c.executionCtx.waitUntil(close()); }
}
const audit = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'loyalty_card_design', entityId });

cardDesignRoutes.post('/preview', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, bodySchema);
  const result = previewCardDesign(body.design);
  if (!result.ok) throw new AppError(result.message, 422, 'CARD_DESIGN_INVALID');
  c.header('Cache-Control', 'no-store');
  return ok(c, result);
});
cardDesignRoutes.get('/starters', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const type = c.req.query('type');
  c.header('Cache-Control', 'private, max-age=300');
  return ok(c, { starters: listStarterCardDesigns(type && /^LP-0[1-8]$/.test(type) ? type : undefined) });
});
cardDesignRoutes.post('/programmes/:programId/from-starter', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const programId = idParam(c, 'programId');
  const body = await parseJsonBody(c.req.raw, z.object({ starterId: z.string().max(20), overrides: z.record(z.string(), z.unknown()).optional() }).strict());
  return withService(c, async (s) => {
    const row = await s.createDraftFromStarter(c.get('businessId'), c.get('userId'), programId, body.starterId, body.overrides ?? {});
    audit(c, 'loyalty.card_design_created', row.id);
    return ok(c, row, 201);
  });
});
cardDesignRoutes.get('/programmes/:programId', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const programId = idParam(c, 'programId');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'), programId)));
});
cardDesignRoutes.post('/programmes/:programId', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const programId = idParam(c, 'programId');
  const body = await parseJsonBody(c.req.raw, bodySchema);
  return withService(c, async (s) => {
    const row = await s.createDraft(c.get('businessId'), c.get('userId'), programId, body.design);
    audit(c, 'loyalty.card_design_created', row.id);
    return ok(c, row, 201);
  });
});
cardDesignRoutes.get('/:id', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c, 'id');
  return withService(c, async (s) => ok(c, await s.get(c.get('businessId'), id)));
});
cardDesignRoutes.put('/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c, 'id');
  const body = await parseJsonBody(c.req.raw, bodySchema);
  return withService(c, async (s) => { const row = await s.updateDraft(c.get('businessId'), id, body.design); audit(c, 'loyalty.card_design_updated', id); return ok(c, row); });
});
cardDesignRoutes.post('/:id/publish', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c, 'id');
  return withService(c, async (s) => { const row = await s.publish(c.get('businessId'), id); audit(c, 'loyalty.card_design_published', id); return ok(c, row); });
});
cardDesignRoutes.post('/:id/archive', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c, 'id');
  return withService(c, async (s) => { const row = await s.archive(c.get('businessId'), id); audit(c, 'loyalty.card_design_archived', id); return ok(c, row); });
});
