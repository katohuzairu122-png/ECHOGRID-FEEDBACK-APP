import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isIntegrationsEnabled } from './integration-flag';
import { IntegrationService } from './integration.service';
import type { TransitionAction } from './integration-registry';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isIntegrationsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});

/** The ONLY actions a business can request. 'activate' is deliberately not routable: activating a paid provider is a separate platform-Owner act, never a business self-service call. */
const ACTIONS: Record<string, TransitionAction> = { 'connect-sandbox': 'connect_sandbox', 'request-activation': 'request_activation', disable: 'disable', disconnect: 'disconnect' };
const body = z.strictObject({ credentialRef: z.string().max(64).optional() });

/**
 * CONT-17: integrations management. A generic 404 unless INTEGRATIONS_ENABLED is exactly "true" (before authentication). Reading needs `loyalty:accounts:view`; changing needs
 * `rewards:manage`; both need business-wide access. Stores a credential REFERENCE NAME only (secret-shaped values are refused); never contacts a provider.
 */
export const integrationRoutes = new Hono<Env>();
integrationRoutes.use('*', gate, authenticate, resolveTenantContext);

async function withService<T>(c: Context<Env>, fn: (s: IntegrationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new IntegrationService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}

integrationRoutes.get('/', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'))));
});

const providerParam = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
integrationRoutes.get('/:providerId/history', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const providerId = providerParam.safeParse(c.req.param('providerId'));
  if (!providerId.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.history(c.get('businessId'), providerId.data)));
});
/** Synthetic connection test: never contacts a provider; the outcome is recorded as history. */
integrationRoutes.post('/:providerId/test', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const providerId = providerParam.safeParse(c.req.param('providerId'));
  if (!providerId.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => {
    const out = await s.testConnection(c.get('businessId'), c.get('userId'), providerId.data);
    c.set('auditMetadata', { action: 'integrations.synthetic_test', entityType: 'integration_connection', entityId: `${c.get('businessId')}:${providerId.data}` });
    return ok(c, out);
  });
});

integrationRoutes.post('/:providerId/:action', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const action = ACTIONS[c.req.param('action')];
  const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).safeParse(c.req.param('providerId'));
  if (!action || !providerId.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const input = await parseJsonBody(c.req.raw, body);
  return withService(c, async (s) => {
    const row = await s.apply(c.get('businessId'), c.get('userId'), providerId.data, action, input.credentialRef);
    c.set('auditMetadata', { action: `integrations.${action}`, entityType: 'integration_connection', entityId: `${c.get('businessId')}:${providerId.data}` });
    return ok(c, row);
  });
});
