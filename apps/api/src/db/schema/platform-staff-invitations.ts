import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

/**
 * PCC-OD04-D: platform staff invitations. An invitation binds ONE verified email to ONE explicit role (support or billing: never admin, never the owner
 * designation). Only the SHA-256 hash of the single-use token is stored; the raw token is shown once to the owner who issues it and is delivered out of band
 * (no email provider is configured by this feature). Rows are never deleted: acceptance and revocation each fill their columns once (database trigger).
 */
export const platformStaffInvitations = pgTable(
  'platform_staff_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull(),
    reason: text('reason').notNull(),
    invitedByUserId: uuid('invited_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    revokeReason: text('revoke_reason'),
  },
  (table) => [
    check('platform_staff_invitations_role_check', sql`${table.role} IN ('support','billing')`),
    check('platform_staff_invitations_email_check', sql`${table.email} = lower(${table.email}) AND char_length(${table.email}) BETWEEN 3 AND 320`),
    check('platform_staff_invitations_token_hash_check', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('platform_staff_invitations_reason_check', sql`char_length(${table.reason}) BETWEEN 8 AND 500`),
    check('platform_staff_invitations_expiry_check', sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + interval '72 hours'`),
    check('platform_staff_invitations_accept_check', sql`(${table.acceptedAt} IS NULL) = (${table.acceptedByUserId} IS NULL)`),
    check(
      'platform_staff_invitations_revocation_check',
      sql`(${table.revokedAt} IS NULL AND ${table.revokedByUserId} IS NULL AND ${table.revokeReason} IS NULL) OR (${table.revokedAt} IS NOT NULL AND ${table.revokedByUserId} IS NOT NULL AND char_length(${table.revokeReason}) BETWEEN 8 AND 500)`,
    ),
    check('platform_staff_invitations_final_check', sql`${table.acceptedAt} IS NULL OR ${table.revokedAt} IS NULL`),
    uniqueIndex('platform_staff_invitations_token_uq').on(table.tokenHash),
    uniqueIndex('platform_staff_invitations_pending_uq').on(table.email).where(sql`${table.acceptedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    index('platform_staff_invitations_created_idx').on(table.createdAt),
  ],
);
