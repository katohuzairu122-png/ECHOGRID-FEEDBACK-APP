import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { UnfinishedTasksService } from './unfinished-tasks.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/** GUIDED-UX-01D phase 1: GET /guided/unfinished. Read-only; business-wide staff only (cashiers, branch-scoped staff and impersonation are refused). */
export const guidedRoutes = new Hono<Env>();
guidedRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);
guidedRoutes.get('/unfinished', async (c) => {
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Business staff access required.', 403, 'PERMISSION_DENIED');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { tasks: await new UnfinishedTasksService(db).list(c.get('businessId'), c.get('permissions')) });
  } finally { c.executionCtx.waitUntil(close()); }
});
