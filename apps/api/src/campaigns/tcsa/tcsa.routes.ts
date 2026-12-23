import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../../config/env';
import { createDb, type Database } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requirePermission } from '../../middleware/require-permission';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import { customerAuthenticate, type CustomerAuthVariables } from '../../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../../middleware/rate-limit';
import type { AuditVariables } from '../../middleware/audit';
import { parseJsonBody } from '../../lib/validate';
import { ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { isTcsaEnabled } from './tcsa.flag';
import { publishBody, TcsaService } from './tcsa.service';
import { templates } from './policy';

const flagGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isTcsaEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
const uuidParam = (v: string): string => { if (!z.uuid().safeParse(v).success) throw new AppError('Invalid identifier.', 400, 'VALIDATION_ERROR'); return v; };

type StaffEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };
async function withService<T, E extends { Bindings: Bindings }>(c: Context<E>, fn: (s: TcsaService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new TcsaService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}

/**
 * TCSA staff routes. A generic 404 unless TCSA_COMMERCIAL_ENABLED is exactly "true" (before authentication). Business-wide access only (a cashier token is on no
 * allow-list for these paths, so cashier responsibilities are unchanged). Publishing needs `survey:manage`; redemption needs `loyalty:serve`.
 */
export const tcsaRoutes = new Hono<StaffEnv>();
tcsaRoutes.use('*', flagGate, authenticate, resolveTenantContext, requireBusinessWideAccess);

tcsaRoutes.get('/templates', requirePermission('survey:view'), (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, Object.entries(templates).map(([id, kinds]) => ({ id, requiredRules: kinds })));
});
tcsaRoutes.get('/publications', requirePermission('survey:view'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.listForBusiness(c.get('businessId'))));
});
tcsaRoutes.post('/publications', requirePermission('survey:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, publishBody);
  const result = await withService(c, (s) => s.publish(c.get('businessId'), c.get('userId'), body));
  c.set('auditMetadata', { action: 'tcsa.publication_created', entityType: 'tcsa_publication', entityId: result.id });
  return ok(c, result, 201);
});
const redeemBody = z.strictObject({ purchaseId: z.uuid() });
tcsaRoutes.post('/tickets/:id/redeem', requirePermission('loyalty:serve'), async (c) => {
  const ticketId = uuidParam(c.req.param('id'));
  const { purchaseId } = await parseJsonBody(c.req.raw, redeemBody);
  const result = await withService(c, (s) => s.redeem(c.get('businessId'), ticketId, purchaseId));
  c.set('auditMetadata', { action: 'tcsa.ticket_redeemed', entityType: 'tcsa_ticket', entityId: ticketId });
  return ok(c, result);
});

const reverseBody = z.strictObject({ reason: z.string().trim().min(1).max(300) });
tcsaRoutes.post('/product-sales/:id/reverse', requirePermission('loyalty:serve'), async (c) => {
  const saleId = uuidParam(c.req.param('id'));
  const { reason } = await parseJsonBody(c.req.raw, reverseBody);
  const result = await withService(c, (s) => s.reverseProductSale(c.get('businessId'), c.get('userId'), saleId, reason));
  c.set('auditMetadata', { action: 'tcsa.product_sale_reversed', entityType: 'tcsa_product_sale', entityId: saleId });
  return ok(c, result);
});

type CustomerEnv = { Bindings: Bindings; Variables: CustomerAuthVariables };
/** Customer routes: signed-in customer only; the customer id comes from the session, never from the request. */
export const tcsaCustomerRoutes = new Hono<CustomerEnv>();
tcsaCustomerRoutes.use('*', flagGate, customerAuthenticate, rateLimitByCustomer());
tcsaCustomerRoutes.get('/publications', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.visibleToCustomer(c.get('customerId')))); });
tcsaCustomerRoutes.get('/tickets', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.myTickets(c.get('customerId')))); });
tcsaCustomerRoutes.post('/publications/:id/claim', async (c) => ok(c, await withService(c, (s) => s.claim(c.get('customerId'), uuidParam(c.req.param('id')))), 201));
tcsaCustomerRoutes.post('/tickets/:id/activate', async (c) => ok(c, await withService(c, (s) => s.activate(c.get('customerId'), uuidParam(c.req.param('id'))))));
