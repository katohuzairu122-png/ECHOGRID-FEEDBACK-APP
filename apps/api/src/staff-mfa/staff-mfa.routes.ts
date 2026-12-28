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
import { StaffMfaService } from './staff-mfa.service';

type Env = { Bindings: Bindings; Variables: AuthVariables };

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
