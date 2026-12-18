import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { anonymousReportRateLimit, rateLimit, rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { qualityAnonymousReportInputSchema, qualityReportInputSchema, qualityReopenInputSchema, qualityTransitionInputSchema, qualityHandlingInputSchema, qualityQueueQuerySchema } from '@echo-grid-feedback/shared-types';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { handleQualityReport, getQualityReport, listOwnQualityReports, listQualityQueue, qualitySummary, reopenOwnQualityReport, transitionQualityReport } from './quality-lifecycle.service';
import { z } from 'zod';
import { qualityReportsGate } from './quality-flag';
import { resolveStaffReporterRole, submitAnonymousQualityReport, submitQualityReport } from './quality-report.service';

async function withDb<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (db: Awaited<ReturnType<typeof createDb>>['db']) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}

const reportId = (value: string): string => {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};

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
  r.get('/', async (c) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await withDb(c, (db) => listOwnQualityReports(db, { kind: 'customer', id: c.get('customerId') }))); });
  r.post('/:id/reopen', async (c) => {
    const id = reportId(c.req.param('id'));
    const input = await parseJsonBody(c.req.raw, qualityReopenInputSchema);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await withDb(c, (db) => reopenOwnQualityReport(db, { kind: 'customer', id: c.get('customerId') }, id, input.note)));
  });
  return r;
}
export const customerQualityReportRoutes = createCustomerQualityReportRoutes();

/**
 * QUALITY-01 batch 6: signed-out visitors. NO authentication and NO identity: the gate answers a generic 404 first while the control is off, then the
 * per-source rate limit, then the closed body. The body never carries a role, an identifier or contact details, and the response never reveals another report.
 * A cashier-scoped token is refused here by the cashier allow-list (this route is not on it). Submit only: there is no read, list or reopen.
 */
export const publicQualityReportRoutes = new Hono<{ Bindings: Bindings }>();
publicQualityReportRoutes.use('*', qualityReportsGate as never, anonymousReportRateLimit());
publicQualityReportRoutes.post('/', async (c) => {
  const input = await parseJsonBody(c.req.raw, qualityAnonymousReportInputSchema);
  c.header('Cache-Control', 'no-store');
  const result = await withDb(c, (db) => submitAnonymousQualityReport(db, input));
  return ok(c, result, result.duplicate ? 200 : 201);
});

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
staffQualityReportRoutes.get('/', async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => listOwnQualityReports(db, { kind: 'user', id: c.get('userId') })));
});
staffQualityReportRoutes.post('/:id/reopen', async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = reportId(c.req.param('id'));
  const input = await parseJsonBody(c.req.raw, qualityReopenInputSchema);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => reopenOwnQualityReport(db, { kind: 'user', id: c.get('userId') }, id, input.note)));
});

/**
 * Platform "Quality & Feedback" workspace. Support and admin only (the role is re-read from the database on every request). The reporter is never
 * identified (role only); internal notes are shown to staff only; every transition is atomic, append-only and audited without the report text.
 */
export const platformQualityReportRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>();
platformQualityReportRoutes.use('*', qualityReportsGate as never, authenticate, requirePlatformRole(['support', 'admin']));
platformQualityReportRoutes.get('/summary', async (c) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await withDb(c, (db) => qualitySummary(db))); });
platformQualityReportRoutes.get('/', async (c) => {
  const parsed = qualityQueueQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) throw new AppError('Invalid filter.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => listQualityQueue(db, parsed.data)));
});
platformQualityReportRoutes.get('/:id', async (c) => {
  const id = reportId(c.req.param('id'));
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => getQualityReport(db, id)));
});
platformQualityReportRoutes.post('/:id/transition', async (c) => {
  const id = reportId(c.req.param('id'));
  const input = await parseJsonBody(c.req.raw, qualityTransitionInputSchema);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => transitionQualityReport(db, c.get('userId'), id, input)));
});
platformQualityReportRoutes.post('/:id/handling', async (c) => {
  const id = reportId(c.req.param('id'));
  const input = await parseJsonBody(c.req.raw, qualityHandlingInputSchema);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => handleQualityReport(db, c.get('userId'), id, input)));
});
