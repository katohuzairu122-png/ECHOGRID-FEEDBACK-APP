import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { BusinessVerificationService, type VerificationActor } from './business-verification.service';
import { ENTITY_TYPES, VERIFICATION_DECISIONS, VERIFICATION_REASON_CODES } from './verification-lifecycle';
import { requireVerificationPlatformPermission } from './verification-permissions';

type BusinessEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };
type PlatformEnv = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

const actorOf = (userId: unknown, c: Context<BusinessEnv> | Context<PlatformEnv>): VerificationActor => ({
  userId: userId as string,
  ipAddress: c.req.header('cf-connecting-ip') ?? null,
  userAgent: c.req.header('user-agent') ?? null,
});
async function withService<T>(c: Context<BusinessEnv> | Context<PlatformEnv>, fn: (s: BusinessVerificationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new BusinessVerificationService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

/**
 * Business side. Owner/Admin only (business-wide access plus `profile:submit`, the same authority that publishes the public profile; Manager and Staff hold
 * neither, D-02). The business id comes from the verified tenant context, never the request. The business can ONLY submit: no route lets it set a state.
 */
export const businessVerificationRoutes = new Hono<BusinessEnv>();
businessVerificationRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);
const submitSchema = z.object({
  entityType: z.enum(ENTITY_TYPES), countryCode: z.string().length(2),
  evidenceIds: z.array(z.uuid()).min(1).max(20), expectedVersion: z.number().int().min(0).optional(),
}).strict();

businessVerificationRoutes.get('/', requirePermission('profile:submit'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.getForBusiness(c.get('businessId'))));
});
businessVerificationRoutes.post('/submit', requirePermission('profile:submit'), async (c) => {
  const body = await parseJsonBody(c.req.raw, submitSchema);
  const result = await withService(c, (s) => s.submit(c.get('businessId'), actorOf(c.get('userId'), c), body));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

/** Platform side: administrator review. `verification:review` is platform-admin only. */
export const platformBusinessVerificationRoutes = new Hono<PlatformEnv>();
platformBusinessVerificationRoutes.use('*', authenticate, requirePlatformRole(['admin']), requireVerificationPlatformPermission('verification:review'));
const decisionSchema = z.object({
  decision: z.enum(VERIFICATION_DECISIONS), reasonCode: z.enum(VERIFICATION_REASON_CODES).nullish(),
  reasonNote: z.string().max(500).nullish(), expectedVersion: z.number().int().min(0).optional(),
}).strict();
const idOf = (c: Context<PlatformEnv>) => {
  const parsed = z.uuid().safeParse(c.req.param('businessId'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'VERIFICATION_NOT_FOUND');
  return parsed.data;
};

platformBusinessVerificationRoutes.get('/queue', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.reviewQueue()));
});
platformBusinessVerificationRoutes.get('/:businessId', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.detailForReview(idOf(c))));
});
platformBusinessVerificationRoutes.post('/:businessId/decisions', async (c) => {
  const { decision, reasonCode, reasonNote, expectedVersion } = await parseJsonBody(c.req.raw, decisionSchema);
  const result = await withService(c, (s) => s.decide(idOf(c), actorOf(c.get('userId'), c), decision, {
    reasonCode: reasonCode ?? null, reasonNote: reasonNote ?? null, ...(expectedVersion === undefined ? {} : { expectedVersion }),
  }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
