import { pgTable, uuid, text, boolean, smallint, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { businesses } from './businesses';
import { branches } from './branches';
import { loyaltyPurchaseEvents } from './loyalty-purchase-events';

export const REVIEW_STATES = ['published', 'withdrawn', 'removed'] as const;
export const REVIEW_MAX_BODY = 1500;

/**
 * COM-LIVE-10 (AMD-COM-06): a verified-purchase review. It references exactly ONE authoritative loyalty purchase event, unique so a purchase can
 * be reviewed once, forever (withdrawing does not free it). A database trigger (migration 0143) requires the event to belong to the reviewer and
 * the same business and to be confirmed at publish time, and copies the branch, so a false or duplicate "verified" claim is impossible even by
 * direct SQL. A QR scan or business membership alone never creates eligibility. The row holds no amount, receipt or balance. Published
 * immediately and post-moderated (report, platform takedown); a business can never hide or delete a review. Deleted with the reviewer's account.
 */
export const communityBusinessReviews = pgTable(
  'community_business_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handle: text('handle').notNull(),
    reviewerCustomerId: uuid('reviewer_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    purchaseEventId: uuid('purchase_event_id').notNull().references(() => loyaltyPurchaseEvents.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(),
    body: text('body'),
    recommends: boolean('recommends'),
    state: text('state').notNull().default('published'),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_business_reviews_handle_uq').on(t.handle),
    uniqueIndex('community_business_reviews_purchase_uq').on(t.purchaseEventId),
    index('community_business_reviews_business_idx').on(t.businessId, t.state, t.createdAt, t.id),
    index('community_business_reviews_reviewer_idx').on(t.reviewerCustomerId, t.createdAt),
    check('community_business_reviews_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('community_business_reviews_rating', sql`${t.rating} BETWEEN 1 AND 5`),
    check('community_business_reviews_state_valid', sql`${t.state} IN ('published','withdrawn','removed')`),
    check('community_business_reviews_body_length', sql`${t.body} IS NULL OR char_length(btrim(${t.body})) BETWEEN 1 AND ${sql.raw(String(REVIEW_MAX_BODY))}`),
    check('community_business_reviews_body_plain_text', sql`${t.body} IS NULL OR (${t.body} !~ '[<>]' AND ${t.body} !~ '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]')`),
  ],
);
