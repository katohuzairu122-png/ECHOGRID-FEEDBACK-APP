import { pgTable, uuid, text, timestamp, integer, jsonb, index, uniqueIndex, check, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { businessPublicProfiles } from './business-profiles';
import { NETWORK_REASON_CODES, NETWORK_LOCALES } from './network-posts';

/**
 * COM-LIVE-02/03/04 (AMD-COM-01..03): customer-authored Community posts. Pre-moderated: every revision is `pending` until a
 * platform moderator approves it; only the approved live revision is ever shown. A customer owns their posts; the author is
 * never a staff user. Deleted with the customer account (cascade) pending the Owner retention decision.
 */
export const CUSTOMER_POST_KINDS = ['status', 'purchase_experience', 'recommendation', 'loyalty_journey'] as const;
export type CustomerPostKind = (typeof CUSTOMER_POST_KINDS)[number];
export const CUSTOMER_POST_STATES = ['pending', 'published', 'rejected', 'removed', 'withdrawn'] as const;
export const CUSTOMER_REVISION_STATUSES = ['pending', 'approved', 'rejected', 'superseded'] as const;
export const CUSTOMER_POST_MAX_BODY = 1000;

const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

export const communityCustomerPosts = pgTable('community_customer_posts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Opaque public identifier (22 base64url characters). */
  handle: text('handle').notNull(),
  authorCustomerId: uuid('author_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  /** Optional business association; the service requires the author to be an authorized member of that business. */
  businessId: uuid('business_id').references(() => businessPublicProfiles.businessId, { onDelete: 'restrict' }),
  state: text('state').notNull().default('pending'),
  liveRevisionId: uuid('live_revision_id'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_customer_posts_handle_uq').on(t.handle),
  index('community_customer_posts_feed_idx').on(t.state, t.publishedAt, t.id),
  index('community_customer_posts_author_idx').on(t.authorCustomerId, t.state, t.createdAt),
  check('community_customer_posts_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
  check('community_customer_posts_kind_valid', sql`${t.kind} IN (${list(CUSTOMER_POST_KINDS)})`),
  check('community_customer_posts_state_valid', sql`${t.state} IN (${list(CUSTOMER_POST_STATES)})`),
  check('community_customer_posts_published_evidence', sql`${t.state} <> 'published' OR (${t.liveRevisionId} IS NOT NULL AND ${t.publishedAt} IS NOT NULL)`),
]);

export const communityCustomerPostRevisions = pgTable('community_customer_post_revisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
  revisionNo: integer('revision_no').notNull(),
  body: text('body').notNull(),
  contentLocale: text('content_locale').notNull(),
  status: text('status').notNull().default('pending'),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'restrict' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  reasonCode: text('reason_code'),
  /** MEDIA-02E: `human` (a moderator decided) or `direct` (the shared screening returned PASS; evidence row required, no human decider). */
  decisionBasis: text('decision_basis').notNull().default('human'),
  publicationId: uuid('publication_id').references((): AnyPgColumn => communityCustomerPublications.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_customer_post_revisions_no_uq').on(t.postId, t.revisionNo),
  uniqueIndex('community_customer_post_revisions_one_pending_uq').on(t.postId).where(sql`${t.status} = 'pending'`),
  index('community_customer_post_revisions_queue_idx').on(t.status, t.createdAt),
  check('community_customer_rev_no_positive', sql`${t.revisionNo} >= 1`),
  check('community_customer_rev_body_length', sql`char_length(btrim(${t.body})) BETWEEN 1 AND ${sql.raw(String(CUSTOMER_POST_MAX_BODY))}`),
  check('community_customer_rev_body_plain_text', sql`${t.body} !~ '[<>]' AND ${t.body} !~ '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'`),
  check('community_customer_rev_locale', sql`${t.contentLocale} IN (${list(NETWORK_LOCALES)})`),
  check('community_customer_rev_status_valid', sql`${t.status} IN (${list(CUSTOMER_REVISION_STATUSES)})`),
  check('community_customer_rev_decision_evidence', sql`${t.status} NOT IN ('approved','rejected') OR (${t.decidedAt} IS NOT NULL AND (${t.decidedBy} IS NOT NULL OR (${t.status} = 'approved' AND ${t.decisionBasis} = 'direct' AND ${t.publicationId} IS NOT NULL)))`),
  check('community_customer_rev_basis_valid', sql`${t.decisionBasis} IN ('human','direct')`),
  check('community_customer_rev_direct_evidence', sql`${t.decisionBasis} = 'human' OR (${t.publicationId} IS NOT NULL AND ${t.decidedBy} IS NULL)`),
  check('community_customer_rev_rejection_reason', sql`(${t.status} = 'rejected') = (${t.reasonCode} IS NOT NULL)`),
  check('community_customer_rev_reason_valid', sql`${t.reasonCode} IS NULL OR ${t.reasonCode} IN (${list(NETWORK_REASON_CODES)})`),
]);

/**
 * MEDIA-02E. Append-only evidence that a customer revision was published directly because the shared screening (the MEDIA-01 contract) returned PASS.
 * Database guards bind it to the exact revision, its author and a sealed digest; moderators keep full authority to remove the post afterwards.
 */
export const communityCustomerPublications = pgTable('community_customer_publications', {
  id: uuid('id').primaryKey().defaultRandom(),
  revisionId: uuid('revision_id').notNull().references((): AnyPgColumn => communityCustomerPostRevisions.id, { onDelete: 'restrict' }),
  postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'restrict' }),
  authorCustomerId: uuid('author_customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  contentDigest: text('content_digest').notNull(),
  screeningOutcome: text('screening_outcome').notNull(),
  policyVersion: text('policy_version').notNull(),
  /** Stable finding codes only, never the text. */
  findings: jsonb('findings').notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_customer_publications_revision_uq').on(t.revisionId),
  index('community_customer_publications_post_idx').on(t.postId, t.createdAt),
  check('community_customer_publications_pass_only', sql`${t.screeningOutcome} = 'PASS'`),
  check('community_customer_publications_digest_valid', sql`${t.contentDigest} ~ '^[0-9a-f]{64}$'`),
]);
