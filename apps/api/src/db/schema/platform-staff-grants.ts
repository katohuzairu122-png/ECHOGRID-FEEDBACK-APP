import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

/**
 * PCC-18C (Owner decision D-2, option B): named platform permissions layered OVER the three existing platform roles. A grant never replaces a role, never confers
 * owner authority and is created or revoked only by the verified platform owner. Rows are never deleted: a revocation fills the revoked_* columns once
 * (database trigger), so the history of who held what stays complete. The permission names are the catalogue in `src/platform/platform-permissions.ts`;
 * the CHECK below is kept in lockstep with it by a unit test.
 */
export const platformStaffGrants = pgTable(
  'platform_staff_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    permission: text('permission').notNull(),
    reason: text('reason').notNull(),
    grantedByUserId: uuid('granted_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    revokeReason: text('revoke_reason'),
  },
  (table) => [
    check(
      'platform_staff_grants_permission_check',
      sql`${table.permission} IN ('platform:customer_support','platform:business_support','platform:billing_operations','platform:compliance','platform:moderation','platform:security','platform:technical_operations','platform:audit_read')`,
    ),
    check('platform_staff_grants_reason_check', sql`char_length(${table.reason}) BETWEEN 8 AND 500`),
    check(
      'platform_staff_grants_revocation_check',
      sql`(${table.revokedAt} IS NULL AND ${table.revokedByUserId} IS NULL AND ${table.revokeReason} IS NULL) OR (${table.revokedAt} IS NOT NULL AND ${table.revokedByUserId} IS NOT NULL AND char_length(${table.revokeReason}) BETWEEN 8 AND 500)`,
    ),
    uniqueIndex('platform_staff_grants_active_uq').on(table.userId, table.permission).where(sql`${table.revokedAt} IS NULL`),
    index('platform_staff_grants_user_idx').on(table.userId, table.createdAt),
  ],
);
