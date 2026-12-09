import { pgTable, uuid, text, integer, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { businesses } from './businesses';

/** REWARD-NOTIFY-01 kinds. All three are derived from a persisted ledger or entitlement row; nothing here is written before that row exists. */
export const CUSTOMER_REWARD_NOTIFICATION_KINDS = ['points_received', 'stamp_received', 'reward_received', 'reward_redeemed'] as const;
export type CustomerRewardNotificationKind = (typeof CUSTOMER_REWARD_NOTIFICATION_KINDS)[number];

/**
 * Customer in-app loyalty inbox. One row per persisted loyalty event. `dedupe_key` is unique per customer and is derived from the source row
 * (`tx:<ledger id>`, `ent:<entitlement id>:received|redeemed`), so a retry, a replayed request or the inbox self-heal can never notify twice.
 * Business and reward names are snapshots taken when the event is recorded, so history stays stable if a business is renamed. Nothing here
 * sends email, SMS or push, and no customer-to-customer path exists.
 */
export const customerRewardNotifications = pgTable(
  'customer_reward_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    businessName: text('business_name').notNull(),
    rewardName: text('reward_name'),
    points: integer('points'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('customer_reward_notifications_customer_dedupe_key').on(t.customerId, t.dedupeKey),
    index('customer_reward_notifications_customer_occurred_idx').on(t.customerId, t.occurredAt, t.id),
    check('customer_reward_notifications_kind_check', sql`${t.kind} in ('points_received','stamp_received','reward_received','reward_redeemed')`),
    check('customer_reward_notifications_points_check', sql`${t.points} is null or ${t.points} > 0`),
  ],
);
