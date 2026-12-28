import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './businesses';
import { users } from './users';

/**
 * D12-TRANSITION-FINAL-R02 (migration 0215, NOT applied anywhere). Staff second factor: an RFC 6238 time-based one-time password per staff user, and short-lived,
 * one-time action proofs bound to user, business, action and a digest. The TOTP secret is stored ONLY as AES-GCM ciphertext (key from the `MFA_ENCRYPTION_KEY`
 * secret binding); without that key the facility refuses to work. A proof is consumed atomically, exactly once, inside the action's own transaction.
 */
export const staffTotpFactors = pgTable(
  'staff_totp_factors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    secretCiphertext: text('secret_ciphertext').notNull(),
    status: text('status').notNull().default('pending'),
    lastUsedStep: bigint('last_used_step', { mode: 'number' }).notNull().default(0),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('staff_totp_factors_user_uq').on(t.userId),
    check('staff_totp_factors_status_check', sql`${t.status} IN ('pending','active')`),
  ],
);

export const staffMfaActionProofs = pgTable(
  'staff_mfa_action_proofs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    action: text('action').notNull(),
    digest: text('digest').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('staff_mfa_action_proofs_user_idx').on(t.userId, t.businessId, t.action),
    check('staff_mfa_action_proofs_digest_check', sql`${t.digest} ~ '^[a-f0-9]{64}$'`),
  ],
);

/**
 * D12-PRODUCTION-READINESS-R01 (migration 0216, file only). Recovery of a lost staff authenticator. A request needs FOUR independent proofs before the factor is
 * reset: the account password (at request and again at completion), control of the verified mailbox, an approval by an independent recovery authority (another
 * platform administrator who proves their own second factor, or the migrator break-glass runbook for a sole administrator) and a cooling-off period. One open
 * request per user. The runtime never deletes a row; the operational record lives in `audit_log` (same transaction) and in these timestamps.
 */
export const staffMfaRecoveryRequests = pgTable(
  'staff_mfa_recovery_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('pending_email'),
    /** SHA-256 of the one-time mailbox token; the raw token exists only in the email. */
    emailTokenHash: text('email_token_hash').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    approverKind: text('approver_kind'),
    approverUserId: uuid('approver_user_id').references(() => users.id, { onDelete: 'restrict' }),
    approvalReference: text('approval_reference'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** The earliest moment completion is allowed (request time plus the cooling-off period). */
    notBefore: timestamp('not_before', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('staff_mfa_recovery_one_open_uq').on(t.userId).where(sql`${t.status} IN ('pending_email','pending_approval','approved')`),
    index('staff_mfa_recovery_status_idx').on(t.status, t.createdAt),
    check('staff_mfa_recovery_status_check', sql`${t.status} IN ('pending_email','pending_approval','approved','completed','rejected','cancelled','expired')`),
    check('staff_mfa_recovery_hash_check', sql`${t.emailTokenHash} ~ '^[a-f0-9]{64}$'`),
    check('staff_mfa_recovery_approver_check', sql`(${t.approverKind} IS NULL AND ${t.approverUserId} IS NULL AND ${t.approvalReference} IS NULL AND ${t.approvedAt} IS NULL)
      OR (${t.approverKind} = 'platform_admin' AND ${t.approverUserId} IS NOT NULL AND ${t.approverUserId} <> ${t.userId} AND char_length(${t.approvalReference}) BETWEEN 8 AND 200 AND ${t.approvedAt} IS NOT NULL)
      OR (${t.approverKind} = 'migrator_runbook' AND ${t.approverUserId} IS NULL AND char_length(${t.approvalReference}) BETWEEN 8 AND 200 AND ${t.approvedAt} IS NOT NULL)`),
    check('staff_mfa_recovery_approved_needs_email_check', sql`${t.status} NOT IN ('approved','completed') OR (${t.emailVerifiedAt} IS NOT NULL AND ${t.approvedAt} IS NOT NULL)`),
  ],
);
