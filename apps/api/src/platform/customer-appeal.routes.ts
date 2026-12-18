import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { listOwnSanctions, submitSanctionAppeal, submitSanctionAppealSchema } from './customer-appeals.service';

/** MASTER-02c: the customer side. Fail-closed 404 unless CUSTOMER_APPEALS_ENABLED is exactly "true". The customer id comes only from the verified session. */
export function createCustomerSanctionAppealRoutes(customerAuthenticate = defaultCustomerAuthenticate) {
  const r = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
  r.use('*', async (c, next) => {
    if (c.env.CUSTOMER_APPEALS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
    await next();
  }, customerAuthenticate, rateLimitByCustomer());
  r.get('/', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { return ok(c, await listOwnSanctions(db, c.get('customerId'))); } finally { c.executionCtx.waitUntil(close()); }
  });
  r.post('/', async (c) => {
    const body = await parseJsonBody(c.req.raw, submitSanctionAppealSchema);
    c.header('Cache-Control', 'private, no-store');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { return ok(c, await submitSanctionAppeal(db, c.get('customerId'), body), 201); } finally { c.executionCtx.waitUntil(close()); }
  });
  return r;
}
export const customerSanctionAppealRoutes = createCustomerSanctionAppealRoutes();
