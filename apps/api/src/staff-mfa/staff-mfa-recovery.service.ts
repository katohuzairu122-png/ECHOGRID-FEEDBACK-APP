import { and, desc, eq, gt, isNull, lt, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { auditLog } from '../db/schema/audit-log';
import { staffMfaActionProofs, staffMfaRecoveryRequests, staffTotpFactors } from '../db/schema/staff-mfa';
import { users } from '../db/schema/users';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';
import { generateTotpSecret, sealSecret } from './totp';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Time a request must wait before it can be completed: long enough for the real owner to notice the notification email and cancel. */
export const MFA_RECOVERY_COOLING_OFF_HOURS = 24;
/** A request that is not completed within this window lapses and must be started again. */
export const MFA_RECOVERY_REQUEST_TTL_HOURS = 72;
const OPEN = ['pending_email', 'pending_approval', 'approved'] as const;

export type RecoveryAudit = { ipAddress?: string | null; userAgent?: string | null };

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * D12-PRODUCTION-READINESS-R01: recovery of a lost staff authenticator. It never bypasses authorization and has no administrator "reset" button:
 *  1. the signed-in user, with the account password, starts a request (only if a factor exists) -> a one-time token goes to the verified mailbox;
 *  2. the user proves the mailbox with that token;
 *  3. an independent authority approves: ANOTHER platform administrator who proves their own second factor (never the requester), or the migrator
 *     break-glass runbook (a sole administrator; see docs). The administrator role alone approves nothing without that second factor;
 *  4. after the cooling-off period the user completes with the password again. Completion, in one transaction: replaces the sealed secret with a fresh
 *     value nobody holds (the lost device can no longer activate it), returns the factor to "pending" so the user must enrol again, revokes every session
 *     and cancels every outstanding action proof.
 * Every step writes an audit_log row in the same transaction. Ordinary password reset never touches the factor.
 */
export class StaffMfaRecoveryService {
  constructor(private readonly db: Database, private readonly encryptionKey: string | undefined) {}

  private audit(tx: Tx, actorUserId: string, action: string, entityId: string, metadata: Record<string, unknown>, ctx: RecoveryAudit) {
    return tx.insert(auditLog).values({ businessId: null, actorUserId, action, entityType: 'staff_mfa_recovery', entityId, metadata, ipAddress: ctx.ipAddress ?? null, userAgent: ctx.userAgent ?? null });
  }

  /** Lapses stale open requests so a fresh one can be made. */
  private async expireStale(tx: Tx, userId?: string): Promise<void> {
    await tx.update(staffMfaRecoveryRequests).set({ status: 'expired', resolvedAt: new Date() })
      .where(and(inArray(staffMfaRecoveryRequests.status, [...OPEN]), lt(staffMfaRecoveryRequests.expiresAt, new Date()), userId ? eq(staffMfaRecoveryRequests.userId, userId) : sql`true`));
  }

  async own(userId: string) {
    await this.db.transaction((tx) => this.expireStale(tx, userId));
    const [row] = await this.db.select().from(staffMfaRecoveryRequests).where(eq(staffMfaRecoveryRequests.userId, userId)).orderBy(desc(staffMfaRecoveryRequests.createdAt)).limit(1);
    if (!row) return null;
    return { id: row.id, status: row.status, emailVerified: row.emailVerifiedAt !== null, approved: row.approvedAt !== null, notBefore: row.notBefore, expiresAt: row.expiresAt };
  }

  async request(userId: string, ctx: RecoveryAudit): Promise<{ id: string; token: string; notBefore: Date; expiresAt: Date }> {
    return this.db.transaction(async (tx) => {
      const [factor] = await tx.select({ status: staffTotpFactors.status }).from(staffTotpFactors).where(eq(staffTotpFactors.userId, userId)).for('update').limit(1);
      if (!factor || factor.status !== 'active') throw new AppError('There is no active authenticator to recover. Set one up instead.', 409, 'MFA_RECOVERY_NOT_NEEDED');
      await this.expireStale(tx, userId);
      const token = newToken();
      const now = Date.now();
      const notBefore = new Date(now + MFA_RECOVERY_COOLING_OFF_HOURS * 3_600_000);
      const expiresAt = new Date(now + MFA_RECOVERY_REQUEST_TTL_HOURS * 3_600_000);
      const inserted = await tx.insert(staffMfaRecoveryRequests).values({ userId, emailTokenHash: await sha256Hex(token), notBefore, expiresAt })
        .onConflictDoNothing().returning({ id: staffMfaRecoveryRequests.id });
      const row = inserted[0];
      if (!row) throw new AppError('A recovery request is already open for this account.', 409, 'MFA_RECOVERY_ALREADY_OPEN');
      await this.audit(tx, userId, 'staff_mfa.recovery_requested', row.id, { notBefore: notBefore.toISOString() }, ctx);
      return { id: row.id, token, notBefore, expiresAt };
    });
  }

  async confirmEmail(userId: string, token: string, ctx: RecoveryAudit): Promise<void> {
    const hash = await sha256Hex(token);
    await this.db.transaction(async (tx) => {
      await this.expireStale(tx, userId);
      const rows = await tx.update(staffMfaRecoveryRequests).set({ status: 'pending_approval', emailVerifiedAt: new Date() })
        .where(and(eq(staffMfaRecoveryRequests.userId, userId), eq(staffMfaRecoveryRequests.status, 'pending_email'), eq(staffMfaRecoveryRequests.emailTokenHash, hash), gt(staffMfaRecoveryRequests.expiresAt, new Date())))
        .returning({ id: staffMfaRecoveryRequests.id });
      const row = rows[0];
      if (!row) throw new AppError('The recovery code is invalid or expired.', 400, 'MFA_RECOVERY_TOKEN_INVALID');
      await this.audit(tx, userId, 'staff_mfa.recovery_email_verified', row.id, {}, ctx);
    });
  }

  async cancel(userId: string, ctx: RecoveryAudit): Promise<void> {
    await this.db.transaction(async (tx) => {
      const rows = await tx.update(staffMfaRecoveryRequests).set({ status: 'cancelled', resolvedAt: new Date() })
        .where(and(eq(staffMfaRecoveryRequests.userId, userId), inArray(staffMfaRecoveryRequests.status, [...OPEN]))).returning({ id: staffMfaRecoveryRequests.id });
      const row = rows[0];
      if (!row) throw new AppError('There is no open recovery request.', 404, 'MFA_RECOVERY_NOT_FOUND');
      await this.audit(tx, userId, 'staff_mfa.recovery_cancelled', row.id, { by: 'owner' }, ctx);
    });
  }

  /** Requests waiting for an independent approver. Counts and identity only; no token hash. */
  async listAwaitingApproval(approverId: string) {
    await this.db.transaction((tx) => this.expireStale(tx));
    return this.db.select({ id: staffMfaRecoveryRequests.id, createdAt: staffMfaRecoveryRequests.createdAt, notBefore: staffMfaRecoveryRequests.notBefore, expiresAt: staffMfaRecoveryRequests.expiresAt, email: users.email, fullName: users.fullName })
      .from(staffMfaRecoveryRequests).innerJoin(users, eq(users.id, staffMfaRecoveryRequests.userId))
      .where(and(eq(staffMfaRecoveryRequests.status, 'pending_approval'), sql`${staffMfaRecoveryRequests.userId} <> ${approverId}`)).orderBy(staffMfaRecoveryRequests.createdAt);
  }

  /** The caller must already have proved their own second factor (route). The approver is re-resolved from the database here, and can never be the requester. */
  async approve(approverId: string, requestId: string, reference: string, ctx: RecoveryAudit): Promise<{ userId: string }> {
    return this.db.transaction(async (tx) => {
      const [approver] = await tx.select({ platformRole: users.platformRole, status: users.status }).from(users).where(eq(users.id, approverId)).limit(1);
      if (!approver || approver.status !== 'active' || approver.platformRole !== 'admin') throw new AppError('Platform administrator access required.', 403, 'PLATFORM_ACCESS_DENIED');
      const [row] = await tx.select().from(staffMfaRecoveryRequests).where(eq(staffMfaRecoveryRequests.id, requestId)).for('update').limit(1);
      if (!row || row.status !== 'pending_approval' || row.expiresAt.getTime() <= Date.now()) throw new AppError('No recovery request is waiting for approval.', 404, 'MFA_RECOVERY_NOT_FOUND');
      if (row.userId === approverId) throw new AppError('You cannot approve your own recovery.', 403, 'MFA_RECOVERY_SELF_APPROVAL');
      await tx.update(staffMfaRecoveryRequests).set({ status: 'approved', approverKind: 'platform_admin', approverUserId: approverId, approvalReference: reference, approvedAt: new Date() }).where(eq(staffMfaRecoveryRequests.id, requestId));
      await this.audit(tx, approverId, 'staff_mfa.recovery_approved', requestId, { subjectUserId: row.userId, reference }, ctx);
      return { userId: row.userId };
    });
  }

  async reject(approverId: string, requestId: string, reference: string, ctx: RecoveryAudit): Promise<{ userId: string }> {
    return this.db.transaction(async (tx) => {
      const [approver] = await tx.select({ platformRole: users.platformRole, status: users.status }).from(users).where(eq(users.id, approverId)).limit(1);
      if (!approver || approver.status !== 'active' || approver.platformRole !== 'admin') throw new AppError('Platform administrator access required.', 403, 'PLATFORM_ACCESS_DENIED');
      const rows = await tx.update(staffMfaRecoveryRequests).set({ status: 'rejected', resolvedAt: new Date() })
        .where(and(eq(staffMfaRecoveryRequests.id, requestId), inArray(staffMfaRecoveryRequests.status, ['pending_email', 'pending_approval', 'approved']))).returning({ userId: staffMfaRecoveryRequests.userId });
      const row = rows[0];
      if (!row) throw new AppError('No open recovery request.', 404, 'MFA_RECOVERY_NOT_FOUND');
      await this.audit(tx, approverId, 'staff_mfa.recovery_rejected', requestId, { subjectUserId: row.userId, reference }, ctx);
      return { userId: row.userId };
    });
  }

  /** The reset. Everything below is ONE transaction: any failure leaves the factor, the sessions and the request exactly as they were. */
  async complete(userId: string, ctx: RecoveryAudit): Promise<{ revokedSessions: number }> {
    if (!this.encryptionKey || this.encryptionKey.length < 16) throw new AppError('Second-factor protection is not available.', 503, 'MFA_UNAVAILABLE');
    const key = this.encryptionKey;
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(staffMfaRecoveryRequests).where(and(eq(staffMfaRecoveryRequests.userId, userId), inArray(staffMfaRecoveryRequests.status, [...OPEN]))).for('update').limit(1);
      if (!row) throw new AppError('There is no open recovery request.', 404, 'MFA_RECOVERY_NOT_FOUND');
      if (row.expiresAt.getTime() <= Date.now()) throw new AppError('The recovery request has expired. Start again.', 409, 'MFA_RECOVERY_EXPIRED');
      if (row.status !== 'approved' || !row.emailVerifiedAt || !row.approvedAt) throw new AppError('The recovery request is not approved yet.', 409, 'MFA_RECOVERY_NOT_APPROVED');
      if (row.notBefore.getTime() > Date.now()) throw new AppError('The cooling-off period has not ended.', 409, 'MFA_RECOVERY_COOLING_OFF');
      const [factor] = await tx.select({ id: staffTotpFactors.id }).from(staffTotpFactors).where(eq(staffTotpFactors.userId, userId)).for('update').limit(1);
      if (!factor) throw new AppError('There is no authenticator to recover.', 409, 'MFA_RECOVERY_NOT_NEEDED');
      // A fresh, never-disclosed secret: the lost device cannot activate the reset factor, and the user must enrol again.
      const sealed = await sealSecret(generateTotpSecret(), key, userId);
      await tx.update(staffTotpFactors).set({ status: 'pending', secretCiphertext: sealed, lastUsedStep: 0, failedAttempts: 0, lockedUntil: null, createdAt: new Date(), activatedAt: null }).where(eq(staffTotpFactors.id, factor.id));
      const revoked = await createRepositories(tx).refreshTokens.revokeAllForUser(userId);
      const proofs = await tx.update(staffMfaActionProofs).set({ consumedAt: new Date() }).where(and(eq(staffMfaActionProofs.userId, userId), isNull(staffMfaActionProofs.consumedAt))).returning({ id: staffMfaActionProofs.id });
      await tx.update(staffMfaRecoveryRequests).set({ status: 'completed', resolvedAt: new Date() }).where(eq(staffMfaRecoveryRequests.id, row.id));
      await this.audit(tx, userId, 'staff_mfa.recovery_completed', row.id, { approverKind: row.approverKind, approverUserId: row.approverUserId, revokedSessions: revoked, cancelledProofs: proofs.length }, ctx);
      return { revokedSessions: revoked };
    });
  }
}
