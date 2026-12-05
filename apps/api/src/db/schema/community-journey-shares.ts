import { pgTable, uuid, text, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { tentashipBadgeAwards } from './tentaship-badges';

/**
 * COM-LIVE-13: a customer's explicit, revocable choice to show ONE authoritative Tentaship Badge award on their Community profile. Nothing is shared
 * automatically: a row exists only because the customer asked for it. It points at the existing award (unique per award), never copies or invents an
 * achievement, and holds no evidence, points, balance, reward or Shuffle/Drops entitlement. A trigger (migration 0148) requires the award to be a
 * customer award belonging to the same customer. Withdrawing hides it again; the award itself is untouched. Deleted with the customer or the award.
 */
export const communityJourneyShares = pgTable(
  'community_journey_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    badgeAwardId: uuid('badge_award_id').notNull().references(() => tentashipBadgeAwards.id, { onDelete: 'cascade' }),
    state: text('state').notNull().default('shared'),
    sharedAt: timestamp('shared_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('community_journey_shares_award_uq').on(t.badgeAwardId),
    index('community_journey_shares_customer_idx').on(t.customerId, t.state, t.sharedAt),
    check('community_journey_shares_state_valid', sql`${t.state} IN ('shared','withdrawn')`),
    check('community_journey_shares_withdrawn_stamp', sql`(${t.state} = 'withdrawn') = (${t.withdrawnAt} IS NOT NULL)`),
  ],
);
