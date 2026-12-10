import { pgTable, uuid, text, timestamp, jsonb, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { businesses } from './businesses';
import { networkPostRevisions } from './network-posts';

/**
 * COMMUNITY-SCREEN-01B: versioned screening policies and the append-only record of screening decisions. NOTHING here grants or changes publication
 * authority (that stays pre-moderation, enforced by the network_* triggers); a decision is evidence of what the checker said about one exact revision.
 *
 * Policies are immutable once written (only their state and activation evidence move) and at most one is active. With no active row the API uses the
 * built-in provisional rule set. Decisions never hold post text: only the digest of the content, the policy version, per-check statuses and reason codes.
 */
export const SCREENING_POLICY_STATES = ['draft', 'active', 'retired'] as const;
export const SCREENING_OUTCOMES = ['eligible', 'correction_required', 'review_required'] as const;
const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

export const communityScreeningPolicies = pgTable('community_screening_policies', {
  id: uuid('id').primaryKey().defaultRandom(),
  version: text('version').notNull(),
  state: text('state').notNull().default('draft'),
  /** The complete policy document (rules and thresholds), validated by the API before use. Immutable after insert. */
  document: jsonb('document').notNull(),
  documentDigest: text('document_digest').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  activatedBy: uuid('activated_by').references(() => users.id, { onDelete: 'restrict' }),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
}, (t) => [
  uniqueIndex('community_screening_policies_version_uq').on(t.version),
  uniqueIndex('community_screening_policies_one_active_uq').on(t.state).where(sql`${t.state} = 'active'`),
  check('community_screening_policies_state_valid', sql`${t.state} IN (${list(SCREENING_POLICY_STATES)})`),
  check('community_screening_policies_active_evidence', sql`${t.state} <> 'active' OR (${t.activatedAt} IS NOT NULL AND ${t.activatedBy} IS NOT NULL)`),
]);

export const communityScreeningDecisions = pgTable('community_screening_decisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  revisionId: uuid('revision_id').notNull().references(() => networkPostRevisions.id, { onDelete: 'restrict' }),
  /** The content digest of the exact revision that was evaluated (so a decision can never be applied to changed content). */
  contentDigest: text('content_digest').notNull(),
  policyVersion: text('policy_version').notNull(),
  outcome: text('outcome').notNull(),
  /** Per check: id, status, applicable, reason code and rule id only. Never any text of the post. */
  checks: jsonb('checks').notNull(),
  /** SHA-256 of the canonical result; with the revision, the content digest and the policy version it makes recording the same result idempotent. A draft revision is edited in place, so the content digest is part of the key. */
  resultDigest: text('result_digest').notNull(),
  evaluatedBy: uuid('evaluated_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_screening_decisions_idem_uq').on(t.revisionId, t.contentDigest, t.policyVersion, t.resultDigest),
  index('community_screening_decisions_business_idx').on(t.businessId, t.createdAt),
  check('community_screening_decisions_outcome_valid', sql`${t.outcome} IN (${list(SCREENING_OUTCOMES)})`),
]);
