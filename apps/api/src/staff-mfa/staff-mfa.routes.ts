import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { users } from '../db/schema/users';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { adminReauthRateLimit } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createDurableObjectPbkdf2Worker } from '../auth/pbkdf2-worker';
import { ManagedCashierService } from '../cashier-accounts/managed-cashier.service';
import type { AuditVariables } from '../middleware/audit';
import { createAccountSecurityEmailService } from '../notifications/email.service';
import { renderMfaRecoveryEmail, type MfaRecoveryEmailKind } from '../auth/auth-emails';
import { resolveClient } from '../lib/client-attribution';
import { StaffMfaService } from './staff-mfa.service';
import { StaffMfaRecoveryService } from './staff-mfa-recovery.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & AuditVariables };

/**
 * D12-TRANSITION-FINAL-R02: staff second-factor enrolment. Staff web tokens only (a cashier token is never on the cashier allow-list for this path). Enrolling needs the
 * account password so a stolen session alone cannot attach an attacker's authenticator.
 */
export const staffMfaRoutes = new Hono<Env>();

async function withDb<T>(c: Context<Env>, fn: (db: Awaited<ReturnType<typeof createDb>>['db']) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}

staffMfaRoutes.get('/status', authenticate, async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withDb(c, (db) => new StaffMfaService(db, c.env.MFA_ENCRYPTION_KEY).status(c.get('userId'))));
});

staffMfaRoutes.post('/totp/enrol', authenticate, adminReauthRateLimit(), async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not available in an impersonation session.', 403, 'MFA_REQUIRED');
  const body = await parseJsonBody(c.req.raw, z.strictObject({ password: z.string().min(1).max(256) }));
  return withDb(c, async (db) => {
    const good = await new ManagedCashierService(db, createDurableObjectPbkdf2Worker(c.env.PASSWORD_HASHER)).verifyAdministratorPassword(c.get('userId'), body.password);
    if (!good) throw new AppError('The password is incorrect.', 401, 'INVALID_CREDENTIALS');
    const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, c.get('userId'))).limit(1);
    c.header('Cache-Control', 'no-store');
    return ok(c, await new StaffMfaService(db, c.env.MFA_ENCRYPTION_KEY).beginEnrolment(c.get('userId'), user?.email ?? 'account'));
  });
});

staffMfaRoutes.post('/totp/activate', authenticate, adminReauthRateLimit(), async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Not available in an impersonation session.', 403, 'MFA_REQUIRED');
  const body = await parseJsonBody(c.req.raw, z.strictObject({ code: z.string().regex(/^\d{6}$/) }));
  await withDb(c, (db) => new StaffMfaService(db, c.env.MFA_ENCRYPTION_KEY).activate(c.get('userId'), body.code));
  c.header('Cache-Control', 'no-store');
  return ok(c, { enrolled: true });
});

/**
 * D12-PRODUCTION-READINESS-R01: authenticator recovery (the account holder's side). Always a staff web session, never impersonated, always the caller's own account.
 * The approval side lives under /platform/staff-mfa-recovery. See StaffMfaRecoveryService for the full model.
 */
async function recoveryContext(c: Context<Env>) {
  if (c.get('impersonatedBy')) throw new AppError('Not available in an impersonation session.', 403, 'MFA_REQUIRED');
  const client = await resolveClient(c.req.raw.headers, c.env.CLIENT_ATTRIBUTION_SECRET, Date.now(), c.env.CLIENT_ATTRIBUTION_SECRET_PREVIOUS);
  return { ipAddress: client.ip ?? null, userAgent: client.userAgent ?? null };
}

async function requirePassword(c: Context<Env>, db: Parameters<Parameters<typeof withDb>[1]>[0], password: string) {
  const good = await new ManagedCashierService(db, createDurableObjectPbkdf2Worker(c.env.PASSWORD_HASHER)).verifyAdministratorPassword(c.get('userId'), password);
  if (!good) throw new AppError('The password is incorrect.', 401, 'INVALID_CREDENTIALS');
}

async function mailOwner(c: Context<Env>, db: Parameters<Parameters<typeof withDb>[1]>[0], kind: MfaRecoveryEmailKind, details: { token?: string; notBefore?: Date } = {}) {
  const [u] = await db.select({ email: users.email, fullName: users.fullName }).from(users).where(eq(users.id, c.get('userId'))).limit(1);
  if (!u?.email) return;
  const rendered = renderMfaRecoveryEmail(u.fullName, kind, details);
  try { await createAccountSecurityEmailService(c.env.ENVIRONMENT, { apiKey: c.env.RESEND_API_KEY, fromAddress: c.env.RESEND_FROM_ADDRESS }).send({ to: u.email, subject: rendered.subject, html: rendered.html }); } catch { /* the recorded state never depends on the mail */ }
}

staffMfaRoutes.get('/recovery', authenticate, async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { request: await withDb(c, (db) => new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).own(c.get('userId'))) });
});

staffMfaRoutes.post('/recovery/request', authenticate, adminReauthRateLimit(), async (c) => {
  const ctx = await recoveryContext(c);
  const body = await parseJsonBody(c.req.raw, z.strictObject({ password: z.string().min(1).max(256) }));
  return withDb(c, async (db) => {
    await requirePassword(c, db, body.password);
    const created = await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).request(c.get('userId'), ctx);
    c.set('auditAlreadyRecorded', true);
    await mailOwner(c, db, 'requested', { token: created.token, notBefore: created.notBefore });
    c.header('Cache-Control', 'no-store');
    // The token is delivered ONLY by email; the response never carries it.
    return ok(c, { requested: true, notBefore: created.notBefore, expiresAt: created.expiresAt });
  });
});

staffMfaRoutes.post('/recovery/confirm-email', authenticate, adminReauthRateLimit(), async (c) => {
  const ctx = await recoveryContext(c);
  const body = await parseJsonBody(c.req.raw, z.strictObject({ token: z.string().regex(/^[a-f0-9]{64}$/) }));
  await withDb(c, (db) => new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).confirmEmail(c.get('userId'), body.token, ctx));
  c.set('auditAlreadyRecorded', true);
  return ok(c, { emailVerified: true });
});

staffMfaRoutes.post('/recovery/cancel', authenticate, async (c) => {
  const ctx = await recoveryContext(c);
  return withDb(c, async (db) => {
    await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).cancel(c.get('userId'), ctx);
    c.set('auditAlreadyRecorded', true);
    await mailOwner(c, db, 'cancelled');
    return ok(c, { cancelled: true });
  });
});

staffMfaRoutes.post('/recovery/complete', authenticate, adminReauthRateLimit(), async (c) => {
  const ctx = await recoveryContext(c);
  const body = await parseJsonBody(c.req.raw, z.strictObject({ password: z.string().min(1).max(256) }));
  return withDb(c, async (db) => {
    await requirePassword(c, db, body.password);
    const result = await new StaffMfaRecoveryService(db, c.env.MFA_ENCRYPTION_KEY).complete(c.get('userId'), ctx);
    c.set('auditAlreadyRecorded', true);
    await mailOwner(c, db, 'completed');
    c.header('Cache-Control', 'no-store');
    return ok(c, { reset: true, signedOutSessions: result.revokedSessions });
  });
});
