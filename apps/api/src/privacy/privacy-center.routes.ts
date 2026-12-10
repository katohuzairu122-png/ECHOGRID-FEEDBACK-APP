import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { parseJsonBody } from '../lib/validate';
import { LEGAL_LOCALES } from '../db/schema/legal-documents';
import { PRIVACY_RIGHTS_KINDS } from '../db/schema/privacy-rights-requests';
import { PrivacyCenterService } from './privacy-center.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

/** LEGAL-CENTER-01H: off unless exactly "true" (needs migration 0158 for the request pathways). A generic 404 before authentication otherwise. */
export const isPrivacyCenterEnabled = (env: { PRIVACY_CENTER_ENABLED?: string | undefined }): boolean => env.PRIVACY_CENTER_ENABLED === 'true';

export const privacyCenterRoutes = new Hono<Env>();
privacyCenterRoutes.use('*', createMiddleware<Env>(async (c, next) => {
  if (!isPrivacyCenterEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
}), customerAuthenticate, rateLimitByCustomer());

async function withService<T>(c: Context<Env>, fn: (s: PrivacyCenterService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new PrivacyCenterService(db as Database));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

const noStore = (c: Context<Env>) => c.header('Cache-Control', 'no-store');

privacyCenterRoutes.get('/', (c) => withService(c, async (s) => {
  noStore(c);
  return ok(c, await s.overview(c.get('customerId'), { communicationsEnabled: c.env.COMMUNICATIONS_ENABLED === 'true' }));
}));

const stateSchema = z.enum(['none', 'granted', 'withdrawn']);
privacyCenterRoutes.put('/preferences/platform-marketing', async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({ desired: z.enum(['granted', 'withdrawn']), expected: stateSchema }));
  return withService(c, async (s) => { noStore(c); return ok(c, await s.setPlatformMarketing(c.get('customerId'), body.desired, body.expected)); });
});

privacyCenterRoutes.post('/preferences/community-discoverability/withdraw', async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({ expected: z.boolean() }));
  return withService(c, async (s) => { noStore(c); return ok(c, await s.withdrawDiscoverability(c.get('customerId'), body.expected)); });
});

privacyCenterRoutes.post('/requests', async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({
    kind: z.enum(PRIVACY_RIGHTS_KINDS), details: z.string().trim().max(2000).optional(), locale: z.enum(LEGAL_LOCALES).default('en'),
  }));
  return withService(c, async (s) => { noStore(c); return ok(c, await s.fileRequest(c.get('customerId'), body.kind, body.details, body.locale), 201); });
});

privacyCenterRoutes.post('/requests/:ref/cancel', (c) => {
  const ref = c.req.param('ref');
  if (!/^PRV-[A-Z0-9]{12}$/.test(ref)) throw new AppError('This request cannot be cancelled.', 404, 'PRIVACY_REQUEST_NOT_CANCELLABLE');
  return withService(c, async (s) => { noStore(c); await s.cancelRequest(c.get('customerId'), ref); return ok(c, { cancelled: true }); });
});
