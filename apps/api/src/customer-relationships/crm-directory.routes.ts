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
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isCrmDirectoryEnabled } from './crm-directory-flag';
import { CustomerDirectoryService } from './customer-directory.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CCP-03 (CONT-03): the business's customer directory, read-only. A generic 404 unless CRM_DIRECTORY_ENABLED is exactly "true" (before
 * authentication). Needs `loyalty:accounts:view` and business-wide access, so a cashier token (which holds neither) never reaches it. Always scoped to
 * the caller's business; returns no contact details; responses are not cacheable.
 */
export const crmDirectoryRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isCrmDirectoryEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
crmDirectoryRoutes.use('*', gate, authenticate, resolveTenantContext);

const querySchema = z.strictObject({
  status: z.enum(['pending', 'active', 'suspended', 'left', 'business_exited', 'closed']).optional(),
  search: z.string().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).optional(),
});

async function withService<T>(c: Context<Env>, fn: (s: CustomerDirectoryService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new CustomerDirectoryService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}

crmDirectoryRoutes.get('/customers', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR', parsed.error.issues);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'), parsed.data)));
});

crmDirectoryRoutes.get('/customers/:membershipId', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const id = z.uuid().safeParse(c.req.param('membershipId'));
  if (!id.success) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.get(c.get('businessId'), id.data)));
});
