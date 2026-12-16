import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimit, rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { qualityReportInputSchema } from '@echo-grid-feedback/shared-types';
import { qualityReportsGate } from './quality-flag';
import { resolveStaffReporterRole, submitQualityReport } from './quality-report.service';

async function withDb<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (db: Awaited<ReturnType<typeof createDb>>['db']) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}

/** Customers. A generic 404 while the control is off; the reporter is the authenticated customer, never a body field. */
export function createCustomerQualityReportRoutes(customerAuthenticate = defaultCustomerAuthenticate) {
  const r = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
  r.use('*', qualityReportsGate as never, customerAuthenticate, rateLimitByCustomer());
  r.post('/', async (c) => {
    const input = await parseJsonBody(c.req.raw, qualityReportInputSchema);
    c.header('Cache-Control', 'private, no-store');
    const result = await withDb(c, (db) => submitQualityReport(db, { kind: 'customer', id: c.get('customerId'), role: 'customer' }, input));
    return ok(c, result, result.duplicate ? 200 : 201);
  });
  return r;
}
export const customerQualityReportRoutes = createCustomerQualityReportRoutes();

/** Business staff, cashiers and platform staff. An impersonated session cannot file a report in the impersonated person's name. */
export const staffQualityReportRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables }>();
staffQualityReportRoutes.use('*', qualityReportsGate as never, authenticate, rateLimit('API_RATE_LIMITER'));
staffQualityReportRoutes.post('/', async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const input = await parseJsonBody(c.req.raw, qualityReportInputSchema);
  c.header('Cache-Control', 'private, no-store');
  const result = await withDb(c, async (db) => {
    const role = await resolveStaffReporterRole(db, c.get('userId'), c.get('cashier') !== undefined);
    return submitQualityReport(db, { kind: 'user', id: c.get('userId'), role }, input);
  });
  return ok(c, result, result.duplicate ? 200 : 201);
});
