import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { BusinessClosureService } from '../business-closure/business-closure.service';
import { ExitGovernanceService } from '../business-closure/exit-governance.service';
import { parseJsonBody } from '../lib/validate';
import type { AuditVariables } from '../middleware/audit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/**
 * BIZ-CLOSE-01 and PCA-02: platform-admin visibility and nonbinding assessment receipts. No closure processing, exit approval or
 * redistribution route: settlement, forfeiture, refund and retention policy remain unapproved.
 */
export const platformBusinessClosureRoutes = new Hono<Env>();
platformBusinessClosureRoutes.use('*', authenticate, requirePlatformRole(['admin']));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function withService<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (s: BusinessClosureService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new BusinessClosureService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

platformBusinessClosureRoutes.get('/', async (c) => {
  const limit = Number(new URL(c.req.url).searchParams.get('limit')) || 50;
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.listPending(limit)));
});

platformBusinessClosureRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) throw new AppError('Closure request not found.', 404, 'NOT_FOUND');
  const detail = await withService(c, (s) => s.detail(id));
  if (!detail) throw new AppError('Closure request not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return ok(c, detail);
});

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const prepareSchema = z.object({ assessmentDigest: digestSchema }).strict();
const reviewSchema = z.object({ assessmentDigest: digestSchema, decision: z.enum(['acknowledged','needs_investigation']) }).strict();

/** PCA-02 preflight: current inventory and independent review of a snapshot.
 * Assessment receipts do not establish an exit occurrence or customer cohort. */
platformBusinessClosureRoutes.get('/business/:businessId/assessment', async c => {
  const id=c.req.param('businessId');
  if (!UUID.test(id)) throw new AppError('Business not found.',404,'EXIT_ASSESSMENT_NOT_FOUND');
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control','private, no-store');
    return ok(c,await new ExitGovernanceService(db).assessment(id.toLowerCase()));
  } finally {c.executionCtx.waitUntil(close());}
});

platformBusinessClosureRoutes.post('/business/:businessId/assessment/prepare', async c => {
  const id=c.req.param('businessId');
  if (!UUID.test(id)) throw new AppError('Business not found.',404,'EXIT_ASSESSMENT_NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,prepareSchema);
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try {
    const result=await new ExitGovernanceService(db).prepare(id.toLowerCase(),c.get('userId'),body.assessmentDigest);
    c.set('auditAlreadyRecorded',true);
    c.header('Cache-Control','private, no-store');
    return ok(c,result);
  } finally {c.executionCtx.waitUntil(close());}
});

platformBusinessClosureRoutes.post('/business/:businessId/assessment/:receiptId/review', async c => {
  const id=c.req.param('businessId'), receiptId=c.req.param('receiptId');
  if (!UUID.test(id)||!UUID.test(receiptId)) throw new AppError('Assessment not found.',404,'EXIT_ASSESSMENT_NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,reviewSchema);
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try {
    const result=await new ExitGovernanceService(db).review(id.toLowerCase(),c.get('userId'),receiptId.toLowerCase(),body.assessmentDigest,body.decision);
    c.set('auditAlreadyRecorded',true);
    c.header('Cache-Control','private, no-store');
    return ok(c,result);
  } finally {c.executionCtx.waitUntil(close());}
});
