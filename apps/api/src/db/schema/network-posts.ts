import {
  pgTable, uuid, text, timestamp, integer, boolean, jsonb, index, uniqueIndex, check, primaryKey, type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { customers } from './customers';
import { businessPublicProfiles } from './business-profiles';
import { businessAssets } from './business-assets';

/**
 * NETWORK-01 (development, additive) widened by BCOMM-03: `official` platform posts and `business` posts. A business post
 * is owned by exactly one business with a BDPN public profile (FK to `business_public_profiles`, immutable), needs ONE platform
 * approver (official keeps two) and may only go live while that profile is published and the business is active.
 *
 * Disciplines taken from NETWORK-00 / BDPN-01: immutable revisions with a content digest, a live-revision pointer,
 * pre-moderation (nothing is visible until approved), reviewer != author, and TWO distinct approvers for an official
 * post. The rules are enforced in the DATABASE as well as in the service (triggers in migration 0077), so a direct
 * SQL session cannot publish an unapproved or self-approved revision.
 */
export const NETWORK_CONTENT_CLASSES = ['official', 'business'] as const;
export type NetworkContentClass = (typeof NETWORK_CONTENT_CLASSES)[number];
export const NETWORK_POST_STATES = ['unpublished', 'published', 'suspended', 'withdrawn', 'archived'] as const;
export type NetworkPostState = (typeof NETWORK_POST_STATES)[number];
export const NETWORK_REVISION_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'superseded'] as const;
export type NetworkRevisionStatus = (typeof NETWORK_REVISION_STATUSES)[number];
export const NETWORK_LOCALES = ['en', 'fr', 'es', 'ar'] as const;
/** Code-owned reason list (NETWORK-00 moderation section 3); also a CHECK in the database. */
export const NETWORK_REASON_CODES = [
  'hate_or_harassment', 'threats', 'sexual_content', 'illegal_goods_services', 'fraud_or_scam', 'impersonation',
  'personal_data', 'misleading_claim', 'competitor_disparagement', 'unsafe_link', 'spam_or_duplicate',
] as const;
export type NetworkReasonCode = (typeof NETWORK_REASON_CODES)[number];
/** Business posts keep the original limit in the service. MEDIA-01C: official posts may use the full database limit (4,000), the same value as the editor and the validators. */
export const NETWORK_MAX_BODY_CHARS = 2000;
export const NETWORK_OFFICIAL_MAX_BODY_CHARS = 4000;
export const NETWORK_DB_MAX_BODY_CHARS = NETWORK_OFFICIAL_MAX_BODY_CHARS;
export const NETWORK_MAX_TITLE_CHARS = 120;
export const NETWORK_REQUIRED_APPROVALS = 2;
export const NETWORK_DEFAULT_EXPIRY_DAYS = 30;

const reasonList = sql.raw(NETWORK_REASON_CODES.map((c) => `'${c}'`).join(','));
const localeList = sql.raw(NETWORK_LOCALES.map((c) => `'${c}'`).join(','));

export const networkPosts = pgTable('network_posts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Opaque public identifier (22 base64url characters); the internal id is never exposed. */
  handle: text('handle').notNull(),
  contentClass: text('content_class').$type<NetworkContentClass>().notNull().default('official'),
  /** BCOMM-03: the owning business of a `business` post (tenant ownership); null for `official`. Immutable. */
  businessId: uuid('business_id').references(() => businessPublicProfiles.businessId, { onDelete: 'restrict' }),
  authorUserId: uuid('author_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  state: text('state').$type<NetworkPostState>().notNull().default('unpublished'),
  liveRevisionId: uuid('live_revision_id').references((): AnyPgColumn => networkPostRevisions.id, { onDelete: 'restrict' }),
  pinned: boolean('pinned').notNull().default(false),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('network_posts_handle_uq').on(t.handle),
  // At most ONE pinned post (platform-wide for official content).
  uniqueIndex('network_posts_one_pinned_uq').on(t.contentClass).where(sql`${t.pinned} AND ${t.state} = 'published'`),
  index('network_posts_feed_idx').on(t.state, t.pinned, t.publishedAt, t.id),
  check('network_posts_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
  check('network_posts_class_valid', sql`${t.contentClass} IN ('official','business')`),
  check('network_posts_business_scope', sql`(${t.contentClass} = 'business') = (${t.businessId} IS NOT NULL)`),
  check('network_posts_pin_official_only', sql`NOT ${t.pinned} OR ${t.contentClass} = 'official'`),
  index('network_posts_business_idx').on(t.businessId, t.state, t.createdAt),
  check('network_posts_state_valid', sql`${t.state} IN ('unpublished','published','suspended','withdrawn','archived')`),
  check('network_posts_pin_requires_published', sql`NOT ${t.pinned} OR ${t.state} = 'published'`),
  check('network_posts_published_has_evidence', sql`${t.state} NOT IN ('published','suspended','archived') OR (${t.liveRevisionId} IS NOT NULL AND ${t.publishedAt} IS NOT NULL AND ${t.expiresAt} IS NOT NULL)`),
  check('network_posts_expiry_after_publish', sql`${t.expiresAt} IS NULL OR ${t.publishedAt} IS NULL OR ${t.expiresAt} > ${t.publishedAt}`),
]);

export const networkPostRevisions = pgTable('network_post_revisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  postId: uuid('post_id').notNull().references(() => networkPosts.id, { onDelete: 'restrict' }),
  revisionNo: integer('revision_no').notNull(),
  /** MEDIA-01C: optional official headline (plain text, at most 120 characters). Part of the content digest when present. */
  title: text('title'),
  /** MEDIA-02F: business publication category (closed set, label only). Part of the content digest when present; immutable once submitted. */
  category: text('category'),
  body: text('body').notNull(),
  linkUrl: text('link_url'),
  contentLocale: text('content_locale').notNull(),
  /** Optional post image: a READY `post_image` asset of the same business. Part of the content digest when present, and immutable once submitted. */
  imageAssetId: uuid('image_asset_id').references(() => businessAssets.id, { onDelete: 'restrict' }),
  /** SHA-256 of the canonical NFC text (body, link, locale); recomputed at submission and approval. */
  contentDigest: text('content_digest').notNull(),
  status: text('status').$type<NetworkRevisionStatus>().notNull().default('draft'),
  createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'restrict' }),
  reasonCode: text('reason_code').$type<NetworkReasonCode>(),
  /** COMMUNITY-SCREEN-01E: 'human' (a platform approver decided) or 'direct_publication' (an eligible-by-rule decision, no human approver). */
  decisionBasis: text('decision_basis').notNull().default('human'),
  /** The recorded publication decision behind a direct publication. The foreign key to community_publication_decisions is added in SQL (migration 0160) to avoid a circular schema import. */
  publicationDecisionId: uuid('publication_decision_id'),
  /** MEDIA-01A: the recorded official direct publication behind an `official_direct` revision (screening PASS by an authorised publisher). */
  officialPublicationId: uuid('official_publication_id').references((): AnyPgColumn => networkOfficialPublications.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('network_post_revisions_no_uq').on(t.postId, t.revisionNo),
  uniqueIndex('network_post_revisions_one_draft_uq').on(t.postId).where(sql`${t.status} = 'draft'`),
  uniqueIndex('network_post_revisions_one_submitted_uq').on(t.postId).where(sql`${t.status} = 'submitted'`),
  index('network_post_revisions_queue_idx').on(t.status, t.submittedAt),
  check('network_rev_no_positive', sql`${t.revisionNo} >= 1`),
  check('network_rev_body_length', sql`char_length(${t.body}) BETWEEN 1 AND ${sql.raw(String(NETWORK_DB_MAX_BODY_CHARS))}`),
  check('network_rev_body_plain_text', sql`${t.body} !~ '<' AND ${t.body} !~ '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'`),
  check('network_rev_title_plain', sql`${t.title} IS NULL OR (char_length(${t.title}) BETWEEN 1 AND ${sql.raw(String(NETWORK_MAX_TITLE_CHARS))} AND ${t.title} !~ '[<>]' AND ${t.title} !~ '[\\x00-\\x1F\\x7F]')`),
  check('network_rev_category_valid', sql`${t.category} IS NULL OR ${t.category} IN ('announcement','business_update','product','service','special_offer','loyalty_reward','event','customer_appreciation','branch_announcement','education','recruitment')`),
  check('network_rev_link_https', sql`${t.linkUrl} IS NULL OR (${t.linkUrl} ~ '^https://[^[:space:]<>"]+$' AND char_length(${t.linkUrl}) <= 2048)`),
  check('network_rev_locale', sql`${t.contentLocale} IN (${localeList})`),
  check('network_rev_digest_format', sql`${t.contentDigest} ~ '^[0-9a-f]{64}$'`),
  check('network_rev_status_valid', sql`${t.status} IN ('draft','submitted','approved','rejected','superseded')`),
  check('network_rev_submitted_evidence', sql`(${t.status} = 'draft') = (${t.submittedAt} IS NULL)`),
  check('network_rev_decision_evidence', sql`${t.status} NOT IN ('approved','rejected') OR (${t.decidedAt} IS NOT NULL AND (${t.decidedBy} IS NOT NULL OR (${t.status} = 'approved' AND ${t.decisionBasis} IN ('direct_publication','official_direct'))))`),
  check('network_rev_decision_basis_valid', sql`${t.decisionBasis} IN ('human','direct_publication','official_direct')`),
  check('network_rev_direct_evidence', sql`${t.decisionBasis} = 'human' OR (${t.decisionBasis} = 'direct_publication' AND ${t.publicationDecisionId} IS NOT NULL AND ${t.officialPublicationId} IS NULL AND ${t.decidedBy} IS NULL AND ${t.status} IN ('approved','superseded')) OR (${t.decisionBasis} = 'official_direct' AND ${t.officialPublicationId} IS NOT NULL AND ${t.publicationDecisionId} IS NULL AND ${t.decidedBy} IS NULL AND ${t.status} IN ('approved','superseded'))`),
  check('network_rev_rejection_reason', sql`(${t.status} = 'rejected') = (${t.reasonCode} IS NOT NULL)`),
  check('network_rev_reason_valid', sql`${t.reasonCode} IS NULL OR ${t.reasonCode} IN (${reasonList})`),
  check('network_rev_decider_not_author', sql`${t.decidedBy} IS NULL OR ${t.decidedBy} <> ${t.createdBy}`),
]);

/**
 * MEDIA-01A: append-only evidence that an AUTHORISED platform publisher published their own official revision directly after the authoritative screening
 * returned PASS. Exactly one row per revision. The database guards (migration 0163) accept `official_direct` only for an official post, only for the post's
 * own author holding the platform `admin` role, only for the exact content digest recorded here, and only with outcome PASS. It never replaces moderation:
 * a published post can still be reported, restricted, suspended, withdrawn and appealed.
 */
export const networkOfficialPublications = pgTable('network_official_publications', {
  id: uuid('id').primaryKey().defaultRandom(),
  revisionId: uuid('revision_id').notNull().references((): AnyPgColumn => networkPostRevisions.id, { onDelete: 'restrict' }),
  postId: uuid('post_id').notNull().references(() => networkPosts.id, { onDelete: 'restrict' }),
  publisherUserId: uuid('publisher_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  contentDigest: text('content_digest').notNull(),
  screeningOutcome: text('screening_outcome').notNull(),
  policyVersion: text('policy_version').notNull(),
  /** MEDIA-01-RBAC-01: the authority the publisher held at publication: the verified platform owner or an active Owner delegation. Enforced by the database guard. */
  authorityBasis: text('authority_basis'),
  delegationId: uuid('delegation_id').references((): AnyPgColumn => networkPublishingDelegations.id, { onDelete: 'restrict' }),
  /** Stable finding codes only (never post text). */
  findings: jsonb('findings').notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('network_official_publications_revision_uq').on(t.revisionId),
  index('network_official_publications_post_idx').on(t.postId, t.createdAt),
  check('network_official_publications_pass_only', sql`${t.screeningOutcome} = 'PASS'`),
  check('network_official_publications_digest_valid', sql`${t.contentDigest} ~ '^[0-9a-f]{64}$'`),
  check('network_official_publications_authority_valid', sql`${t.authorityBasis} IS NULL OR ${t.authorityBasis} IN ('owner','delegation')`),
]);

/**
 * MEDIA-01-RBAC-01. The single trusted source of the platform owner identity. Rows are INSERTED only by the database migrator through the governed
 * runbook (scripts/ownership/designate-platform-owner.sql); the application's runtime role has SELECT only, so no API call, role or permission can
 * create, change or transfer ownership. Never derived from an e-mail address, an environment value, a profile field or a client-supplied identifier.
 * Append-only except for ending a designation (ended_at/ended_reference). At most one open designation exists.
 */
export const platformOwnerDesignations = pgTable('platform_owner_designations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  designatedAt: timestamp('designated_at', { withTimezone: true }).notNull().defaultNow(),
  /** The Owner's own reference for the designation (a decision record or ticket); never a credential. */
  designationReference: text('designation_reference').notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endedReference: text('ended_reference'),
}, (t) => [
  uniqueIndex('platform_owner_one_open_uq').on(sql`(1)`).where(sql`${t.endedAt} IS NULL`),
  check('platform_owner_reference_valid', sql`char_length(${t.designationReference}) BETWEEN 8 AND 200`),
  check('platform_owner_end_evidence', sql`(${t.endedAt} IS NULL) = (${t.endedReference} IS NULL)`),
]);

/**
 * MEDIA-01-RBAC-01. Explicit, Owner-controlled official-publishing delegations. The platform administrator role alone never confers direct publishing.
 * `network:delegate_publisher` is never a delegable scope. Revocation is terminal and never deletes history; rows are never deleted.
 */
export const networkPublishingDelegations = pgTable('network_publishing_delegations', {
  id: uuid('id').primaryKey().defaultRandom(),
  granteeUserId: uuid('grantee_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  canAuthor: boolean('can_author').notNull().default(false),
  canPublishDirect: boolean('can_publish_direct').notNull().default(false),
  canManageOfficial: boolean('can_manage_official').notNull().default(false),
  canViewAudit: boolean('can_view_audit').notNull().default(false),
  status: text('status').notNull().default('active'),
  grantedByUserId: uuid('granted_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  /** The Owner who made the latest change; the database guard requires it to be the verified owner. */
  updatedByUserId: uuid('updated_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  reasonCode: text('reason_code'),
  auditRef: uuid('audit_ref').notNull().defaultRandom(),
}, (t) => [
  uniqueIndex('network_publishing_delegations_open_uq').on(t.granteeUserId).where(sql`${t.status} <> 'revoked'`),
  index('network_publishing_delegations_status_idx').on(t.status, t.grantedAt),
  check('network_pub_deleg_status_valid', sql`${t.status} IN ('active','suspended','revoked')`),
  check('network_pub_deleg_any_scope', sql`${t.canAuthor} OR ${t.canPublishDirect} OR ${t.canManageOfficial} OR ${t.canViewAudit}`),
  check('network_pub_deleg_publish_needs_author', sql`NOT ${t.canPublishDirect} OR ${t.canAuthor}`),
  check('network_pub_deleg_expiry_after_grant', sql`${t.expiresAt} IS NULL OR ${t.expiresAt} > ${t.grantedAt}`),
  check('network_pub_deleg_status_evidence', sql`(${t.status} = 'revoked') = (${t.revokedAt} IS NOT NULL) AND (${t.status} <> 'suspended' OR ${t.suspendedAt} IS NOT NULL)`),
  check('network_pub_deleg_reason_valid', sql`${t.reasonCode} IS NULL OR ${t.reasonCode} ~ '^[a-z][a-z0-9_]{2,59}$'`),
]);

/** One row per distinct approver of a submitted revision. Two are required before a post can be published. */
export const networkRevisionApprovals = pgTable('network_revision_approvals', {
  revisionId: uuid('revision_id').notNull().references(() => networkPostRevisions.id, { onDelete: 'restrict' }),
  approverUserId: uuid('approver_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.approverUserId] })]);

/**
 * BCOMM-04 voluntary follow (NETWORK-00 section 6): a customer follows a PUBLISHED business by its profile. A follow is NOT a loyalty membership,
 * Community membership, consent grant, notification subscription or marketing permission, and carries no balance. It is deleted with the customer
 * account (FK cascade). A business can see a thresholded follower COUNT at most, never who follows.
 */
export const networkFollows = pgTable('network_follows', {
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => businessPublicProfiles.businessId, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.customerId, t.businessId] }),
  index('network_follows_business_idx').on(t.businessId, t.createdAt),
]);

export const NETWORK_ENGAGEMENT_EVENT_TYPES = ['impression', 'engagement', 'follow', 'unfollow'] as const;
export type NetworkEngagementEventType = (typeof NETWORK_ENGAGEMENT_EVENT_TYPES)[number];

/**
 * BCOMM-05 engagement events. Recorded ONLY by the server on behalf of a signed-in customer: an impression when the Feed returned a business
 * post, an engagement when the customer opened the post's link, a follow/unfollow when the customer chose it. No business or staff role can write
 * here. Repeats are impossible by construction: one impression/engagement per customer, subject and UTC day (unique index); follow and
 * unfollow rows are real distinct actions. Deleted with the customer account (FK cascade); a retention period is an open Owner decision. Business
 * users only ever read thresholded aggregates, never rows, customers or counts below the group size.
 */
export const networkEngagementEvents = pgTable('network_engagement_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => businessPublicProfiles.businessId, { onDelete: 'restrict' }),
  /** The post for impression/engagement; the business id itself for follow/unfollow (so the unique index is total). */
  subjectId: uuid('subject_id').notNull(),
  eventType: text('event_type').$type<NetworkEngagementEventType>().notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  eventDay: text('event_day').notNull().default(sql`to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD')`),
}, (t) => [
  uniqueIndex('network_engagement_once_per_day_uq').on(t.customerId, t.eventType, t.subjectId, t.eventDay)
    .where(sql`${t.eventType} IN ('impression','engagement')`),
  index('network_engagement_business_idx').on(t.businessId, t.eventType, t.occurredAt),
  index('network_engagement_subject_idx').on(t.subjectId, t.eventType),
  check('network_engagement_type_valid', sql`${t.eventType} IN ('impression','engagement','follow','unfollow')`),
  check('network_engagement_day_format', sql`${t.eventDay} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
]);
