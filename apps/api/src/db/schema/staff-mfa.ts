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
