import { pgTable, uuid, text, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';
import { communityBusinessReviews } from './community-reviews';

export const RESPONSE_STATES = ['published', 'withdrawn', 'removed'] as const;
export const RESPONSE_MAX_BODY = 1000;

/**
 * COM-LIVE-11: a business's public reply to a review of that business. At most ONE response per review (unique). It is a separate row: it can never
 * change, hide, reorder or delete the review or its rating, and the review's counts and average ignore it. A trigger (migration 0146) requires the
 * review to belong to the same business and to be published when the response is created. Written only by an authorized business user for their own
 * business; the author may edit (marked) or withdraw it; reportable and removable by platform moderation. Deleted with the review.
 */
export const communityReviewResponses = pgTable(
  'community_review_responses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handle: text('handle').notNull(),
    reviewId: uuid('review_id').notNull().references(() => communityBusinessReviews.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    responderUserId: uuid('responder_user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    state: text('state').notNull().default('published'),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_review_responses_handle_uq').on(t.handle),
    uniqueIndex('community_review_responses_review_uq').on(t.reviewId),
    index('community_review_responses_business_idx').on(t.businessId, t.state, t.createdAt),
    check('community_review_responses_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('community_review_responses_state_valid', sql`${t.state} IN ('published','withdrawn','removed')`),
    check('community_review_responses_body_length', sql`char_length(btrim(${t.body})) BETWEEN 1 AND ${sql.raw(String(RESPONSE_MAX_BODY))}`),
    check('community_review_responses_body_plain_text', sql`${t.body} !~ '[<>]' AND ${t.body} !~ '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'`),
  ],
);
