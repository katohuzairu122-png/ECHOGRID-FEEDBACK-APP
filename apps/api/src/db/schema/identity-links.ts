import { pgTable, uuid, text, timestamp, uniqueIndex, check, index } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';

/**
 * CX-27/32 (migration 0122): a VERIFIED association between one customer identity and one staff (business) user. Created only
 * after the person re-enters the OTHER account's password (proof of control of both); matching email or phone alone never
 * creates a row. It grants NO session and NO privilege: it only lets the screens offer "switch account", and every switch still
 * requires that account's own password. At most one active link per customer and per user (partial unique indexes). The pair is
 * immutable and a revoked link cannot be revived (trigger in the migration); a new link is a new row, so history is kept.
 */
export const IDENTITY_LINK_STATUSES = ['active', 'revoked'] as const;
export const IDENTITY_LINK_ORIGINS = ['customer_session', 'staff_session'] as const;

export const identityLinks = pgTable(
  'identity_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('active'),
    /** Which side's signed-in session started the link (the other side's password was re-entered). */
    linkedVia: text('linked_via').notNull(),
    linkedAt: timestamp('linked_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedVia: text('revoked_via'),
  },
  (t) => [
    uniqueIndex('identity_links_active_customer_uq').on(t.customerId).where(sql`${t.status} = 'active'`),
    uniqueIndex('identity_links_active_user_uq').on(t.userId).where(sql`${t.status} = 'active'`),
    index('identity_links_user_idx').on(t.userId),
    check('identity_links_status_check', sql`${t.status} IN ('active', 'revoked')`),
    check('identity_links_linked_via_check', sql`${t.linkedVia} IN ('customer_session', 'staff_session')`),
    check('identity_links_revoked_via_check', sql`${t.revokedVia} IS NULL OR ${t.revokedVia} IN ('customer_session', 'staff_session')`),
    check('identity_links_revoked_consistent', sql`(${t.status} = 'revoked') = (${t.revokedAt} IS NOT NULL)`),
  ],
);
