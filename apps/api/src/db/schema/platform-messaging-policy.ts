import { pgTable, smallint, integer, uuid, timestamp, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * MSG-A8 (Owner ruling): the central, platform-administered abuse control for starting NEW customer conversations. A singleton row (id = 1).
 * Not a commercial limit and never billed. There is no seed row: without one the code default (30 per staff identity per rolling hour) applies,
 * so behaviour is unchanged until a platform administrator changes it. `new_conversations_per_business_per_hour` is an OPTIONAL aggregate ceiling per
 * business (NULL = none) that stops one business from multiplying the per-staff limit through several staff identities; it has no default value
 * because the Owner has not set a number. Replies inside existing conversations are never counted. Applied to a shared database only by explicit
 * Owner instruction (docs/MIGRATION-GOVERNANCE.md).
 */
export const platformMessagingPolicy = pgTable(
  'platform_messaging_policy',
  {
    id: smallint('id').primaryKey().default(1),
    newConversationsPerStaffPerHour: integer('new_conversations_per_staff_per_hour').notNull().default(30),
    newConversationsPerBusinessPerHour: integer('new_conversations_per_business_per_hour'),
    version: integer('version').notNull().default(1),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('platform_messaging_policy_singleton', sql`${t.id} = 1`),
    check('platform_messaging_policy_staff_bounds', sql`${t.newConversationsPerStaffPerHour} BETWEEN 1 AND 200`),
    check(
      'platform_messaging_policy_business_bounds',
      sql`${t.newConversationsPerBusinessPerHour} IS NULL OR ${t.newConversationsPerBusinessPerHour} BETWEEN 1 AND 5000`,
    ),
  ],
);
