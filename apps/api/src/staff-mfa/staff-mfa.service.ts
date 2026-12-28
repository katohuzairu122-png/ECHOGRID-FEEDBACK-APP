import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { staffMfaActionProofs, staffTotpFactors } from '../db/schema/staff-mfa';
import { AppError } from '../lib/errors';
import { base32Encode, generateTotpSecret, openSecret, sealSecret, verifyTotp } from './totp';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Tx;

export const MFA_MAX_FAILURES = 5;
export const MFA_LOCK_MINUTES = 15;
/** An action proof lives two minutes: long enough to confirm in the interface, short enough to be useless later. */
export const MFA_PROOF_TTL_SECONDS = 120;
export const TRANSITION_MFA_ACTION = 'loyalty.programme_transition';

/**
 * D12-TRANSITION-FINAL-R02: the staff second factor. Fails CLOSED: with no `MFA_ENCRYPTION_KEY` nothing can be enrolled or verified (503 MFA_UNAVAILABLE).
 * A proof is bound to the authenticated user, the business, one action and one digest, expires quickly and is consumed exactly once.
 */
export class StaffMfaService {
  constructor(private readonly db: Database, private readonly encryptionKey: string | undefined, private readonly issuer = 'Tentaship') {}

  private key(): string {
    if (!this.encryptionKey || this.encryptionKey.length < 16) throw new AppError('Second-factor protection is not available.', 503, 'MFA_UNAVAILABLE');
    return this.encryptionKey;
  }

  async status(userId: string): Promise<{ enrolled: boolean; pending: boolean; available: boolean }> {
    const [row] = await this.db.select({ status: staffTotpFactors.status }).from(staffTotpFactors).where(eq(staffTotpFactors.userId, userId)).limit(1);
    return { enrolled: row?.status === 'active', pending: row?.status === 'pending', available: Boolean(this.encryptionKey && this.encryptionKey.length >= 16) };
  }

  /** Starts (or restarts, while still pending) an enrolment. The secret is returned ONCE and stored only sealed. */
  async beginEnrolment(userId: string, accountLabel: string): Promise<{ secret: string; otpauthUri: string }> {
    const key = this.key();
    const secret = generateTotpSecret();
    const sealed = await sealSecret(secret, key, userId);
    const inserted = await this.db.insert(staffTotpFactors).values({ userId, secretCiphertext: sealed, status: 'pending' })
      .onConflictDoUpdate({ target: staffTotpFactors.userId, set: { secretCiphertext: sealed, createdAt: new Date(), failedAttempts: 0, lockedUntil: null }, setWhere: eq(staffTotpFactors.status, 'pending') })
      .returning({ id: staffTotpFactors.id });
    if (inserted.length === 0) throw new AppError('A second factor is already active on this account.', 409, 'MFA_ALREADY_ENROLLED');
    const b32 = base32Encode(secret);
    const label = encodeURIComponent(`${this.issuer}:${accountLabel}`);
    return { secret: b32, otpauthUri: `otpauth://totp/${label}?secret=${b32}&issuer=${encodeURIComponent(this.issuer)}&algorithm=SHA1&digits=6&period=30` };
  }

  async activate(userId: string, code: string): Promise<void> {
    await this.guarded(userId, () => this.db.transaction(async (tx) => {
      const factor = await this.lockFactor(tx, userId, 'pending');
      await this.checkCode(tx, factor, userId, code);
      await tx.update(staffTotpFactors).set({ status: 'active', activatedAt: new Date() }).where(eq(staffTotpFactors.id, factor.id));
    }));
  }

  /** Verifies a current code for an ACTIVE factor without issuing a proof (used to authorise a recovery approval). Same replay protection and lockout as every other check. */
  async verifyCode(userId: string, code: string): Promise<void> {
    await this.guarded(userId, () => this.db.transaction(async (tx) => {
      const factor = await this.lockFactor(tx, userId, 'active');
      await this.checkCode(tx, factor, userId, code);
    }));
  }

  /** Verifies a code for the user and issues a one-time proof bound to (user, business, action, digest). */
  async issueProof(userId: string, businessId: string, action: string, digest: string, code: string): Promise<{ proofId: string; expiresAt: Date }> {
    return this.guarded(userId, () => this.db.transaction(async (tx) => {
      const factor = await this.lockFactor(tx, userId, 'active');
      await this.checkCode(tx, factor, userId, code);
      const expiresAt = new Date(Date.now() + MFA_PROOF_TTL_SECONDS * 1000);
      const [row] = await tx.insert(staffMfaActionProofs).values({ userId, businessId, action, digest, expiresAt }).returning({ id: staffMfaActionProofs.id });
      if (!row) throw new Error('Insert returned no row');
      return { proofId: row.id, expiresAt };
    }));
  }

  /** Atomically consumes the proof. Call INSIDE the action's transaction: if the action rolls back the proof is not spent. */
  async consumeProof(tx: Executor, proofId: string | undefined, userId: string, businessId: string, action: string, digest: string): Promise<void> {
    if (!proofId || !/^[0-9a-f-]{36}$/.test(proofId)) throw new AppError('A second-factor confirmation is required.', 403, 'MFA_REQUIRED');
    const rows = await tx.update(staffMfaActionProofs).set({ consumedAt: new Date() })
      .where(and(eq(staffMfaActionProofs.id, proofId), eq(staffMfaActionProofs.userId, userId), eq(staffMfaActionProofs.businessId, businessId),
        eq(staffMfaActionProofs.action, action), eq(staffMfaActionProofs.digest, digest), isNull(staffMfaActionProofs.consumedAt), gt(staffMfaActionProofs.expiresAt, new Date())))
      .returning({ id: staffMfaActionProofs.id });
    if (rows.length === 0) throw new AppError('The second-factor confirmation is invalid, expired or already used.', 403, 'MFA_PROOF_INVALID');
  }

  /** Runs a verification; a rejected code increments the persistent failure counter (5 failures lock the factor for 15 minutes) and answers 401. */
  private async guarded<T>(userId: string, run: () => Promise<T>): Promise<T> {
    try { return await run(); } catch (error) {
      if (!(error instanceof MfaCodeRejected)) throw error;
      await this.db.update(staffTotpFactors).set({
        failedAttempts: sql`${staffTotpFactors.failedAttempts} + 1`,
        lockedUntil: sql`CASE WHEN ${staffTotpFactors.failedAttempts} + 1 >= ${MFA_MAX_FAILURES} THEN now() + (${MFA_LOCK_MINUTES} * interval '1 minute') ELSE ${staffTotpFactors.lockedUntil} END`,
      }).where(eq(staffTotpFactors.userId, userId));
      throw new AppError(error.replayed ? 'That code was already used. Wait for the next one.' : 'The code is incorrect.', 401, 'MFA_CODE_INVALID');
    }
  }

  private async lockFactor(tx: Tx, userId: string, status: 'pending' | 'active') {
    const [factor] = await tx.select().from(staffTotpFactors).where(eq(staffTotpFactors.userId, userId)).for('update').limit(1);
    if (!factor || factor.status !== status) throw new AppError(status === 'active' ? 'Set up your authenticator app first.' : 'No enrolment is in progress.', 403, 'MFA_NOT_ENROLLED');
    return factor;
  }

  private async checkCode(tx: Tx, factor: typeof staffTotpFactors.$inferSelect, userId: string, code: string): Promise<void> {
    const now = Date.now();
    if (factor.lockedUntil && factor.lockedUntil.getTime() > now) throw new AppError('Too many incorrect codes. Try again later.', 429, 'MFA_LOCKED');
    const secret = await openSecret(factor.secretCiphertext, this.key(), userId);
    const step = await verifyTotp(secret, code, now);
    if (step === null || step <= factor.lastUsedStep) {
      // The failure counter is written OUTSIDE this transaction (see guarded), so a rejected code cannot roll its own penalty back.
      throw new MfaCodeRejected(step !== null);
    }
    await tx.update(staffTotpFactors).set({ lastUsedStep: step, failedAttempts: 0, lockedUntil: null }).where(eq(staffTotpFactors.id, factor.id));
  }
}

/** Marker so callers can persist the failure counter outside the rolled-back transaction. */
export class MfaCodeRejected extends Error { constructor(readonly replayed: boolean) { super('Incorrect or already used code.'); } }
