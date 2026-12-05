import { pgTable, uuid, text, boolean, timestamp, index, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';

/**
 * COM-LIVE-15/16: Community profile of a customer. Separate from the global
 * `customers` profile so discoverability is an explicit opt-in (default
 * false) and the Community bio is capped at 160 characters. Contains no
 * contact details by design.
 */
export const communityCustomerProfiles = pgTable(
  'community_customer_profiles',
  {
    customerId: uuid('customer_id')
      .primaryKey()
      .references(() => customers.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    bio: text('bio'),
    avatarKey: text('avatar_key'),
    discoverable: boolean('discoverable').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('community_customer_profiles_discoverable_idx').on(table.discoverable, table.displayName),
    check(
      'community_customer_profiles_display_name_check',
      sql`char_length(btrim(${table.displayName})) BETWEEN 1 AND 60`,
    ),
    check('community_customer_profiles_bio_check', sql`${table.bio} IS NULL OR char_length(${table.bio}) <= 160`),
  ],
);

/** COM-LIVE-17: one-way customer-to-customer follow. Never grants messaging. */
export const communityCustomerFollows = pgTable(
  'community_customer_follows',
  {
    followerId: uuid('follower_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    followeeId: uuid('followee_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.followerId, table.followeeId] }),
    index('community_customer_follows_followee_idx').on(table.followeeId),
    check('community_customer_follows_no_self_check', sql`${table.followerId} <> ${table.followeeId}`),
  ],
);

/** COM-LIVE-21: customer-to-customer block. Directional row, enforced symmetrically in queries. */
export const communityCustomerBlocks = pgTable(
  'community_customer_blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    index('community_customer_blocks_blocked_idx').on(table.blockedId),
    check('community_customer_blocks_no_self_check', sql`${table.blockerId} <> ${table.blockedId}`),
  ],
);
