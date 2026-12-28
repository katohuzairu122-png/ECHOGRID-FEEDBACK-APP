import { Hono } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { users } from '../db/schema/users';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import type { AuditVariables } from '../middleware/audit';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { adminReauthRateLimit } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createAccountSecurityEmailService } from '../notifications/email.service';
import { renderMfaRecoveryEmail, type MfaRecoveryEmailKind } from '../auth/auth-emails';
import { StaffMfaService } from '../staff-mfa/staff-mfa.service';
import { StaffMfaRecoveryService } from '../staff-mfa/staff-mfa-recovery.service';
import { resolveClient } from '../lib/client-attribution';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/**
 * D12-PRODUCTION-READINESS-R01: the independent recovery authority. Platform administrators only (re-resolved from the database on every request), never for their own
 * request, and every approval needs the approver's OWN current authenticator code plus a recorded reference. A sole administrator has no approver here by design: that
 * case uses the migrator break-glass runbook (docs/architecture/builds/TENTASHIP/D12_MFA_RECOVERY_AND_PRODUCTION_KEY_RUNBOOK.md).
 */
export const platformStaffMfaRecoveryRoutes = new Hono<Env>();
platformStaffMfaRecoveryRoutes.use('*', authenticate, requirePlatformRole(['admin']));

const referenceSchema = z.string().trim().min(8).max(200);

async function notify(c: { env: Bindings }, db: Awaited<ReturnType<typeof createDb>>['db'], userId: string, kind: MfaRecoveryEmailKind) {
  const [u] = await db.select({ email: users.email, fullName: users.fullName }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u?.email) return;
  const rendered = renderMfaRecoveryEmail(u.fullName, kind);
  try { await createAccountSecurityEmailService(c.env.ENVIRONMENT, { apiKey: c.env.RESEND_API_KEY, fromAddress: c.env.RESEND_FROM_ADDRESS }).send({ to: u.email, subject: rendered.subject, html: rendered.html }); } catch { /* a mail failure never blocks or hides the recorded decision */ }
}

async function clientOf(c: { req: { raw: Request }; env: Bindings }) {
  const client = await resolveClient(c.req.raw.headers, c.env.CLIENT_ATTRIBUTION_SECRET, Date.now(), c.env.CLIENT_ATTRIBUTION_SECRET_PREVIOUS);
  return { ipAddress: client.ip ?? null, userAgent: client.userAgent ?? null };
}

platformStaffMfaRecoveryRoutes.get('/', async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, { requests: await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).listAwaitingApproval(c.get('userId')) });
  } finally { c.executionCtx.waitUntil(close()); }
});

platformStaffMfaRecoveryRoutes.post('/:id/approve', adminReauthRateLimit(), async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Not found.', 404, 'MFA_RECOVERY_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, z.strictObject({ reference: referenceSchema, code: z.string().regex(/^\d{6}$/) }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    // The approver proves their OWN authenticator first; an administrator without an enrolled factor cannot approve anything.
    await new StaffMfaService(db, c.env.MFA_ENCRYPTION_KEY).verifyCode(c.get('userId'), body.code);
    const { userId } = await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).approve(c.get('userId'), id.data, body.reference, await clientOf(c));
    c.set('auditAlreadyRecorded', true);
    await notify(c, db, userId, 'approved');
    return ok(c, { approved: true });
  } finally { c.executionCtx.waitUntil(close()); }
});

platformStaffMfaRecoveryRoutes.post('/:id/reject', adminReauthRateLimit(), async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Not found.', 404, 'MFA_RECOVERY_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, z.strictObject({ reference: referenceSchema }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const { userId } = await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).reject(c.get('userId'), id.data, body.reference, await clientOf(c));
    c.set('auditAlreadyRecorded', true);
    await notify(c, db, userId, 'rejected');
    return ok(c, { rejected: true });
  } finally { c.executionCtx.waitUntil(close()); }
});
