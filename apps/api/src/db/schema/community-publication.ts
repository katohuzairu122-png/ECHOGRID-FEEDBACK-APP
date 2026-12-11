import { pgTable, uuid, text, timestamp, jsonb, integer, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { businesses } from './businesses';
import { networkPostRevisions, networkPosts } from './network-posts';
import { legalDocumentVersions } from './legal-documents';

/**
 * COMMUNITY-SCREEN-01E: direct publication evidence. Nothing here is a free-standing authority: a business post can go live without a platform approver
 * ONLY through the guard in migration 0160, which demands a `publish_direct` decision row bound to the exact revision digest and the active bundle,
 * inside its validity window, while the independent control is on. All four tables hold no post text and no personal data.
 */
export const BUNDLE_STATES = ['draft', 'active', 'retired'] as const;
export const ENFORCEMENT_KINDS = ['pre_publication_rejection', 'post_removal', 'reinstatement', 'voided'] as const;
export const PUBLICATION_DECISION_OUTCOMES = ['correction_required', 'publish_direct', 'route_to_review'] as const;
const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

/** One immutable version of the three rule sets that together decide direct publication. At most one is active; activation needs Owner and counsel references. */
export const publicationPolicyBundles = pgTable('publication_policy_bundles', {
  id: uuid('id').primaryKey().defaultRandom(),
  version: text('version').notNull(),
  state: text('state').notNull().default('draft'),
  contentPolicyVersion: text('content_policy_version').notNull(),
  screeningRulesVersion: text('screening_rules_version').notNull(),
  eligibilityRulesVersion: text('eligibility_rules_version').notNull(),
  /** Thresholds and wording lists (PublicationParameters). Immutable after insert. */
  parameters: jsonb('parameters').notNull(),
  parametersDigest: text('parameters_digest').notNull(),
  ownerApprovalReference: text('owner_approval_reference'),
  counselReviewReference: text('counsel_review_reference'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  activatedBy: uuid('activated_by').references(() => users.id, { onDelete: 'restrict' }),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
}, (t) => [
  uniqueIndex('publication_policy_bundles_version_uq').on(t.version),
  uniqueIndex('publication_policy_bundles_one_active_uq').on(t.state).where(sql`${t.state} = 'active'`),
  check('publication_policy_bundles_state_valid', sql`${t.state} IN (${list(BUNDLE_STATES)})`),
  check('publication_policy_bundles_active_evidence', sql`${t.state} <> 'active' OR (${t.activatedAt} IS NOT NULL AND ${t.activatedBy} IS NOT NULL AND ${t.ownerApprovalReference} IS NOT NULL AND ${t.counselReviewReference} IS NOT NULL)`),
  check('publication_policy_bundles_digest_valid', sql`${t.parametersDigest} ~ '^[a-f0-9]{64}$'`),
]);

/** Append-only enforcement ledger (01D matrix). Levels are computed from it, never stored. A reversal is a new `voided` row, never an edit. */
export const communityEnforcementActions = pgTable('community_enforcement_actions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  severity: text('severity').notNull(),
  reasonCode: text('reason_code'),
  postId: uuid('post_id').references(() => networkPosts.id, { onDelete: 'restrict' }),
  revisionId: uuid('revision_id').references(() => networkPostRevisions.id, { onDelete: 'restrict' }),
  voidsActionId: uuid('voids_action_id'),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  recordedBy: uuid('recorded_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('community_enforcement_actions_business_idx').on(t.businessId, t.occurredAt),
  uniqueIndex('community_enforcement_actions_one_void_uq').on(t.voidsActionId).where(sql`${t.voidsActionId} IS NOT NULL`),
  check('community_enforcement_actions_kind_valid', sql`${t.kind} IN (${list(ENFORCEMENT_KINDS)})`),
  check('community_enforcement_actions_severity_valid', sql`${t.severity} IN ('S1','S2','S3')`),
  check('community_enforcement_actions_void_shape', sql`(${t.kind} = 'voided') = (${t.voidsActionId} IS NOT NULL)`),
]);

/** SCR-D8: a business's acknowledgement of the published Community Standards version. Recorded only; enforcement is off until the terms are approved. */
export const businessPostingAcknowledgements = pgTable('business_posting_acknowledgements', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  acknowledgedByUserId: uuid('acknowledged_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  legalDocumentVersionId: uuid('legal_document_version_id').notNull().references(() => legalDocumentVersions.id, { onDelete: 'restrict' }),
  versionNo: integer('version_no').notNull(),
  locale: text('locale').notNull(),
  contentDigest: text('content_digest').notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('business_posting_acknowledgements_uq').on(t.businessId, t.legalDocumentVersionId),
  check('business_posting_acknowledgements_digest_valid', sql`${t.contentDigest} ~ '^[a-f0-9]{64}$'`),
]);

/** Append-only record of every publication decision with its facts snapshot. `expires_at` bounds how long a `publish_direct` row can authorise go-live. */
export const communityPublicationDecisions = pgTable('community_publication_decisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  revisionId: uuid('revision_id').notNull().references(() => networkPostRevisions.id, { onDelete: 'restrict' }),
  contentDigest: text('content_digest').notNull(),
  bundleId: uuid('bundle_id').references(() => publicationPolicyBundles.id, { onDelete: 'restrict' }),
  outcome: text('outcome').notNull(),
  reasons: jsonb('reasons').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  decidedBy: uuid('decided_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [
  uniqueIndex('community_publication_decisions_idem_uq').on(t.revisionId, t.contentDigest),
  index('community_publication_decisions_business_idx').on(t.businessId, t.decidedAt),
  check('community_publication_decisions_outcome_valid', sql`${t.outcome} IN (${list(PUBLICATION_DECISION_OUTCOMES)})`),
  check('community_publication_decisions_direct_needs_bundle', sql`${t.outcome} <> 'publish_direct' OR ${t.bundleId} IS NOT NULL`),
  check('community_publication_decisions_hash_valid', sql`${t.snapshotHash} ~ '^[a-f0-9]{64}$'`),
]);
