import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { communityCustomerPosts } from './community-customer-posts';
import { communityCustomerPostComments } from './community-comments';
import { communityBusinessReviews } from './community-reviews';
import { communityReviewResponses } from './community-review-responses';
import { NETWORK_REASON_CODES } from './network-posts';

export const REPORT_STATUSES = ['open', 'actioned', 'dismissed'] as const;
export const REPORT_NOTE_MAX = 300;
const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

/**
 * COM-LIVE-08: a customer report of a post, comment or verified-purchase review (COM-LIVE-10). Exactly one subject per row. One OPEN report per
 * reporter and subject (partial unique index), so repeated reporting cannot inflate a queue. Reports are moderation evidence: resolved rows
 * are kept, with the moderator and outcome, until the reporter's account is deleted. The reported author is never told who reported.
 */
export const communityContentReports = pgTable(
  'community_content_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterCustomerId: uuid('reporter_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    postId: uuid('post_id').references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id').references(() => communityCustomerPostComments.id, { onDelete: 'cascade' }),
    reviewId: uuid('review_id').references(() => communityBusinessReviews.id, { onDelete: 'cascade' }),
    responseId: uuid('response_id').references(() => communityReviewResponses.id, { onDelete: 'cascade' }),
    reasonCode: text('reason_code').notNull(),
    note: text('note'),
    status: text('status').notNull().default('open'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'restrict' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolution: text('resolution'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_reports_open_post_uq').on(t.reporterCustomerId, t.postId).where(sql`${t.status} = 'open' AND ${t.postId} IS NOT NULL`),
    uniqueIndex('community_reports_open_comment_uq').on(t.reporterCustomerId, t.commentId).where(sql`${t.status} = 'open' AND ${t.commentId} IS NOT NULL`),
    uniqueIndex('community_reports_open_review_uq').on(t.reporterCustomerId, t.reviewId).where(sql`${t.status} = 'open' AND ${t.reviewId} IS NOT NULL`),
    index('community_reports_review_idx').on(t.reviewId),
    uniqueIndex('community_reports_open_response_uq').on(t.reporterCustomerId, t.responseId).where(sql`${t.status} = 'open' AND ${t.responseId} IS NOT NULL`),
    index('community_reports_response_idx').on(t.responseId),
    index('community_reports_queue_idx').on(t.status, t.createdAt),
    index('community_reports_post_idx').on(t.postId),
    index('community_reports_comment_idx').on(t.commentId),
    check('community_reports_one_subject', sql`(${t.postId} IS NOT NULL)::int + (${t.commentId} IS NOT NULL)::int + (${t.reviewId} IS NOT NULL)::int + (${t.responseId} IS NOT NULL)::int = 1`),
    check('community_reports_reason_valid', sql`${t.reasonCode} IN (${list(NETWORK_REASON_CODES)})`),
    check('community_reports_status_valid', sql`${t.status} IN (${list(REPORT_STATUSES)})`),
    check('community_reports_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) <= ${sql.raw(String(REPORT_NOTE_MAX))}`),
    check('community_reports_resolution_valid', sql`${t.resolution} IS NULL OR ${t.resolution} IN ('removed','no_action')`),
    check('community_reports_resolved_evidence', sql`(${t.status} = 'open') = (${t.resolvedAt} IS NULL AND ${t.resolvedBy} IS NULL AND ${t.resolution} IS NULL)`),
  ],
);
