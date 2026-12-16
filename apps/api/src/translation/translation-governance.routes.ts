import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimit, rateLimitByCustomer } from '../middleware/rate-limit';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { translationCorrectionCreateSchema, translationCorrectionQuerySchema, translationCorrectionTransitionSchema, translationNoticeAckSchema } from '@echo-grid-feedback/shared-types';
import { translationGovernanceGate, translationNoticeGate } from './translation-flag';
import {
  acknowledgeTranslationNotice, createTranslationCorrection, getTranslationCorrection, listTranslationCorrections, transitionTranslationCorrection, translationGovernanceOverview,
} from './translation-governance.service';

async function withDb<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (db: Awaited<ReturnType<typeof createDb>>['db']) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}
const correctionId = (value: string): string => {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};

/** 02C, customers. The person is the authenticated customer, never a body field. */
export function createCustomerTranslationNoticeRoutes(customerAuthenticate = defaultCustomerAuthenticate) {
  const r = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
  r.use('*', translationNoticeGate as never, customerAuthenticate, rateLimitByCustomer());
  r.post('/', async (c) => {
    const ack = await parseJsonBody(c.req.raw, translationNoticeAckSchema);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await withDb(c, (db) => acknowledgeTranslationNotice(db, { kind: 'customer', id: c.get('customerId') }, ack)));
  });
  return r;
}
export const customerTranslationNoticeRoutes = createCustomerTranslationNoticeRoutes();

/** 02C, staff (business, cashier, platform). An impersonated session cannot acknowledge in the impersonated person's name. */
export const staffTranslationNoticeRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables }>();
staffTranslationNoticeRoutes.use('*', translationNoticeGate as never, authenticate, rateLimit('API_RATE_LIMITER'));
staffTranslationNoticeRoutes.post('/', async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const ack = await parseJsonBody(c.req.raw, translationNoticeAckSchema);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => acknowledgeTranslationNotice(db, { kind: 'user', id: c.get('userId') }, ack)));
});

/** 02E and 02F: the platform "Translation governance" workspace. Support and admin; approval and release are the administrator's (checked again in the service). */
export const platformTranslationGovernanceRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>();
platformTranslationGovernanceRoutes.use('*', translationGovernanceGate as never, authenticate, requirePlatformRole(['support', 'admin']));
platformTranslationGovernanceRoutes.get('/overview', async (c) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await withDb(c, (db) => translationGovernanceOverview(db))); });
platformTranslationGovernanceRoutes.get('/corrections', async (c) => {
  const parsed = translationCorrectionQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) throw new AppError('Invalid filter.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => listTranslationCorrections(db, parsed.data)));
});
platformTranslationGovernanceRoutes.get('/corrections/:id', async (c) => {
  const id = correctionId(c.req.param('id'));
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => getTranslationCorrection(db, id)));
});
platformTranslationGovernanceRoutes.post('/corrections', async (c) => {
  const input = await parseJsonBody(c.req.raw, translationCorrectionCreateSchema);
  c.header('Cache-Control', 'private, no-store');
  return ok(c, await withDb(c, (db) => createTranslationCorrection(db, c.get('userId'), input)), 201);
});
platformTranslationGovernanceRoutes.post('/corrections/:id/transition', async (c) => {
  const id = correctionId(c.req.param('id'));
  const input = await parseJsonBody(c.req.raw, translationCorrectionTransitionSchema);
  c.header('Cache-Control', 'private, no-store');
  const role = c.get('platformRole') === 'admin' ? 'admin' : 'support';
  return ok(c, await withDb(c, (db) => transitionTranslationCorrection(db, { userId: c.get('userId'), role }, id, input)));
});
