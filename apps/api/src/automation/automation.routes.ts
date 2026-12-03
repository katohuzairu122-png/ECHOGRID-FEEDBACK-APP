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
import { isAutomationEnabled } from './automation-flag';
import { AutomationService } from './automation.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CONT-07: management of a business's automation workflows and their runs. A generic 404 unless AUTOMATION_ENABLED is exactly "true" (before authentication).
 * Reading needs `loyalty:accounts:view`; changing needs `rewards:manage`; both need business-wide access (no cashier). There is deliberately NO route that
 * injects a trigger event: events come only from server-side domain code, so a staff user cannot forge one to start runs for customers.
 */
export const automationRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isAutomationEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
automationRoutes.use('*', gate, authenticate, resolveTenantContext, requireEntitlement('automation_workflows'));

const createBody = z.strictObject({ name: z.string().min(1).max(80), definition: z.record(z.string(), z.unknown()) });
const confirmBody = z.strictObject({ confirm: z.literal(true) });

async function withService<T>(c: Context<Env>, fn: (s: AutomationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new AutomationService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}
const idParam = (c: Context<Env>) => {
  const parsed = z.uuid().safeParse(c.req.param('id'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};
const audit = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'automation', entityId });

automationRoutes.get('/workflows', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'))));
});
automationRoutes.post('/workflows', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, createBody);
  return withService(c, async (s) => {
    const row = await s.createWorkflow(c.get('businessId'), c.get('userId'), body.name, body.definition);
    audit(c, 'automation.workflow_created', row.id);
    return ok(c, row, 201);
  });
});
for (const [action, method] of [['enable', 'enable'], ['pause', 'pause'], ['archive', 'archive']] as const) {
  automationRoutes.post(`/workflows/:id/${action}`, requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
    const id = idParam(c);
    await parseJsonBody(c.req.raw, confirmBody);
    return withService(c, async (s) => {
      const row = await s[method](c.get('businessId'), id);
      audit(c, `automation.workflow_${action}d`, id);
      return ok(c, row);
    });
  });
}
automationRoutes.get('/runs', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const wf = c.req.query('workflowId');
  const parsed = wf === undefined ? { success: true as const, data: undefined } : z.uuid().safeParse(wf);
  if (!parsed.success) throw new AppError('Invalid workflow id.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.listRuns(c.get('businessId'), parsed.data)));
});
automationRoutes.get('/runs/:id/steps', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.stepsOf(c.get('businessId'), id)));
});
automationRoutes.post('/runs/:id/cancel', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  return withService(c, async (s) => {
    const row = await s.cancelRun(c.get('businessId'), id, new Date());
    audit(c, 'automation.run_cancelled', id);
    return ok(c, row);
  });
});
