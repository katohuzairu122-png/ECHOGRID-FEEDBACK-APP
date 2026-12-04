import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { BusinessProfileService, PROFILE_REASON_CODES, type ProfileActor } from '../business-profile/business-profile.service';
import { requireProfilePlatformPermission } from './business-profile-permissions';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/** A11: platform review of submitted public profiles (BDPN decision D-03). Platform ADMIN with `profile:moderate` only; the service enforces digest binding and reviewer != submitter. */
export const platformBusinessProfileModerationRoutes = new Hono<Env>();
platformBusinessProfileModerationRoutes.use('*', authenticate, requirePlatformRole(['admin']), requireProfilePlatformPermission('profile:moderate'));

const reason = z.enum(PROFILE_REASON_CODES);
const approveSchema = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/), expectedVersion: z.number().int().min(0).optional() }).strict();
const rejectSchema = z.object({ reasonCode: reason, internalNote: z.string().max(500).nullish() }).strict();
const suspendSchema = z.object({ reasonCode: reason, internalNote: z.string().max(500).nullish() }).strict();

const idOf = (c: Context<Env>, name: string) => {
  const parsed = z.uuid().safeParse(c.req.param(name));
  if (!parsed.success) throw new AppError('Not found.', 404, 'PROFILE_NOT_FOUND');
  return parsed.data;
};
const actorOf = (c: Context<Env>): ProfileActor => ({
  userId: c.get('userId') as string,
  role: 'platform_admin',
  ipAddress: c.req.header('cf-connecting-ip') ?? null,
  userAgent: c.req.header('user-agent') ?? null,
});
async function withService<T>(c: Context<Env>, fn: (s: BusinessProfileService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new BusinessProfileService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

platformBusinessProfileModerationRoutes.get('/queue', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.reviewQueue()));
});
platformBusinessProfileModerationRoutes.get('/revisions/:revisionId', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.getRevisionForReview(idOf(c, 'revisionId'))));
});
platformBusinessProfileModerationRoutes.post('/revisions/:revisionId/approve', async (c) => {
  const { digest, expectedVersion } = await parseJsonBody(c.req.raw, approveSchema);
  const result = await withService(c, (s) => s.approve(idOf(c, 'revisionId'), actorOf(c), digest, expectedVersion === undefined ? {} : { expectedVersion }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
platformBusinessProfileModerationRoutes.post('/revisions/:revisionId/reject', async (c) => {
  const { reasonCode, internalNote } = await parseJsonBody(c.req.raw, rejectSchema);
  const result = await withService(c, (s) => s.reject(idOf(c, 'revisionId'), actorOf(c), reasonCode, internalNote));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
platformBusinessProfileModerationRoutes.post('/businesses/:businessId/suspend', async (c) => {
  const { reasonCode, internalNote } = await parseJsonBody(c.req.raw, suspendSchema);
  const result = await withService(c, (s) => s.suspend(idOf(c, 'businessId'), actorOf(c), reasonCode, internalNote));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
platformBusinessProfileModerationRoutes.post('/businesses/:businessId/lift-suspension', async (c) => {
  const result = await withService(c, (s) => s.liftSuspension(idOf(c, 'businessId'), actorOf(c)));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
