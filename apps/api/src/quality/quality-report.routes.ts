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
import { qualityAttachmentsGate } from './quality-attachment-flag';
import { ATTACHMENT_MAX_BYTES, httpScanner, listQualityAttachments, readCleanAttachment, rescanQualityAttachment, sweepQualityAttachmentTombstones, uploadQualityAttachment } from './quality-attachment.service';
import type { R2BucketLike } from '../assets/r2-asset-store';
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


function attachmentBucket(env: Bindings): R2BucketLike {
  if (!env.EVIDENCE_BUCKET) throw new AppError('Screenshot storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  return env.EVIDENCE_BUCKET;
}
/** Reads the raw image body with the size ceiling enforced before and after reading; nothing is trusted from the client except the declared type, which is checked against the bytes. */
async function readImageBody(c: { req: { raw: Request; header(n: string): string | undefined } }): Promise<{ bytes: Uint8Array; type: string }> {
  const declared = Number(c.req.header('content-length') ?? '0');
  if (declared > ATTACHMENT_MAX_BYTES + 1024) throw new AppError('The file is too large (2 MB at most).', 413, 'FILE_TOO_LARGE');
  return { bytes: new Uint8Array(await c.req.raw.arrayBuffer()), type: c.req.header('content-type') ?? '' };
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
  r.get('/', async (c) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await withDb(c, (db) => listOwnQualityReports(db, { kind: 'customer', id: c.get('customerId') }))); });
  r.post('/:id/reopen', async (c) => {
    const id = reportId(c.req.param('id'));
    const input = await parseJsonBody(c.req.raw, qualityReopenInputSchema);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await withDb(c, (db) => reopenOwnQualityReport(db, { kind: 'customer', id: c.get('customerId') }, id, input.note)));
  });
  r.post('/:id/attachments', qualityAttachmentsGate as never, async (c) => {
    const id = reportId(c.req.param('id'));
    const { bytes, type } = await readImageBody(c);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await withDb(c, (db) => uploadQualityAttachment({ db, bucket: attachmentBucket(c.env), scanner: httpScanner(c.env) }, { kind: 'customer', id: c.get('customerId') }, id, bytes, type)), 201);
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
staffQualityReportRoutes.post('/:id/attachments', qualityAttachmentsGate as never, async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = reportId(c.req.param('id'));
  const { bytes, type } = await readImageBody(c);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => uploadQualityAttachment({ db, bucket: attachmentBucket(c.env), scanner: httpScanner(c.env) }, { kind: 'user', id: c.get('userId') }, id, bytes, type)), 201);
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
platformQualityReportRoutes.get('/:id/attachments', qualityAttachmentsGate as never, async (c) => {
  const id = reportId(c.req.param('id'));
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => listQualityAttachments(db, id)));
});
/** Only a CLEAN screenshot is served: as a download, never sniffed or rendered inline, never cached. */
platformQualityReportRoutes.get('/:id/attachments/:aid', qualityAttachmentsGate as never, async (c) => {
  const id = reportId(c.req.param('id')); const aid = reportId(c.req.param('aid'));
  const file = await withDb(c, (db) => readCleanAttachment({ db, bucket: attachmentBucket(c.env) }, c.get('userId'), id, aid));
  return new Response(file.bytes as unknown as BodyInit, { status: 200, headers: {
    'Content-Type': file.contentType, 'Content-Disposition': 'attachment; filename="screenshot"', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin',
  } });
});
platformQualityReportRoutes.post('/:id/attachments/:aid/rescan', qualityAttachmentsGate as never, async (c) => {
  const id = reportId(c.req.param('id')); const aid = reportId(c.req.param('aid'));
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => rescanQualityAttachment({ db, bucket: attachmentBucket(c.env), scanner: httpScanner(c.env) }, c.get('userId'), id, aid)));
});
/** Admin only: removes stored objects whose attachment row is gone (report purge, account erasure). */
platformQualityReportRoutes.post('/attachments/sweep', qualityAttachmentsGate as never, async (c) => {
  if (c.get('platformRole') !== 'admin') throw new AppError('Forbidden.', 403, 'FORBIDDEN');
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => sweepQualityAttachmentTombstones({ db, bucket: attachmentBucket(c.env) }, c.get('userId'))));
});
