import { pgTable, uuid, text, timestamp, boolean, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { BUSINESS_POST_REPORT_REASONS, NOTICE_KINDS, APPEAL_OUTCOMES, REPORT_NOTE_MAX, APPEAL_TEXT_MAX } from '@echo-grid-feedback/shared-types';
import { users } from './users';
import { customers } from './customers';
import { businesses } from './businesses';
import { networkPosts, NETWORK_REASON_CODES } from './network-posts';
import { communityEnforcementActions } from './community-publication';

/**
 * COMMUNITY-SCREEN-01F/01G (migration 0161): reports, moderation notices and appeals for BUSINESS Community posts. None of these tables holds post text.
 * Reports are the only mutable table (open -> dismissed or actioned, once, by a guard trigger). Notices, appeals and appeal decisions are append-only.
 */
const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));
export const BUSINESS_REPORT_STATUSES = ['open', 'dismissed', 'actioned'] as const;

export const businessPostReports = pgTable('business_post_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  postId: uuid('post_id').notNull().references(() => networkPosts.id, { onDelete: 'restrict' }),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  reporterCustomerId: uuid('reporter_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
  reasonCode: text('reason_code').notNull(),
  priority: text('priority').notNull(),
  note: text('note'),
  status: text('status').notNull().default('open'),
  /** Set when a moderator hid the post pending review (matrix row 8). The decision follows; no enforcement event exists until it is confirmed. */
  hiddenPendingAt: timestamp('hidden_pending_at', { withTimezone: true }),
  hiddenPendingBy: uuid('hidden_pending_by').references(() => users.id, { onDelete: 'restrict' }),
  resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'restrict' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('business_post_reports_open_uq').on(t.reporterCustomerId, t.postId).where(sql`${t.status} = 'open'`),
  index('business_post_reports_queue_idx').on(t.status, t.priority, t.createdAt),
  index('business_post_reports_post_idx').on(t.postId),
  check('business_post_reports_reason_valid', sql`${t.reasonCode} IN (${list(BUSINESS_POST_REPORT_REASONS)})`),
  check('business_post_reports_priority_valid', sql`${t.priority} IN ('urgent','normal')`),
  check('business_post_reports_status_valid', sql`${t.status} IN (${list(BUSINESS_REPORT_STATUSES)})`),
  check('business_post_reports_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) <= ${sql.raw(String(REPORT_NOTE_MAX))}`),
  check('business_post_reports_resolved_evidence', sql`(${t.status} = 'open') = (${t.resolvedAt} IS NULL AND ${t.resolvedBy} IS NULL)`),
]);

export const communityModerationNotices = pgTable('community_moderation_notices', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  actionId: uuid('action_id').references(() => communityEnforcementActions.id, { onDelete: 'restrict' }),
  postId: uuid('post_id').references(() => networkPosts.id, { onDelete: 'restrict' }),
  reasonCode: text('reason_code'),
  /** Whether automated screening contributed to the decision. A person always decides (matrix §6 item 3). */
  automatedChecksContributed: boolean('automated_checks_contributed').notNull().default(false),
  /** Code-owned effect of the decision (for example `post_hidden`, `level_1`, `level_2`, `appeal_upheld`); the wording is not stored here. */
  effectCode: text('effect_code').notNull(),
  appealDeadlineAt: timestamp('appeal_deadline_at', { withTimezone: true }),
  createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('community_moderation_notices_business_idx').on(t.businessId, t.createdAt),
  check('community_moderation_notices_kind_valid', sql`${t.kind} IN (${list(NOTICE_KINDS)})`),
  check('community_moderation_notices_reason_valid', sql`${t.reasonCode} IS NULL OR ${t.reasonCode} IN (${list(NETWORK_REASON_CODES)})`),
  check('community_moderation_notices_effect_length', sql`char_length(${t.effectCode}) BETWEEN 1 AND 64`),
]);

export const communityAppeals = pgTable('community_appeals', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  noticeId: uuid('notice_id').notNull().references(() => communityModerationNotices.id, { onDelete: 'restrict' }),
  actionId: uuid('action_id').notNull().references(() => communityEnforcementActions.id, { onDelete: 'restrict' }),
  filedBy: uuid('filed_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  statement: text('statement').notNull(),
  filedAt: timestamp('filed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_appeals_one_per_notice_uq').on(t.noticeId),
  index('community_appeals_business_idx').on(t.businessId, t.filedAt),
  check('community_appeals_statement_length', sql`char_length(${t.statement}) BETWEEN 1 AND ${sql.raw(String(APPEAL_TEXT_MAX))}`),
]);

export const communityAppealDecisions = pgTable('community_appeal_decisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  appealId: uuid('appeal_id').notNull().references(() => communityAppeals.id, { onDelete: 'restrict' }),
  outcome: text('outcome').notNull(),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  /** Required exactly when the outcome is `modified`: the replacement policy reason code (and so severity). */
  replacementReasonCode: text('replacement_reason_code'),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('community_appeal_decisions_one_per_appeal_uq').on(t.appealId),
  check('community_appeal_decisions_outcome_valid', sql`${t.outcome} IN (${list(APPEAL_OUTCOMES)})`),
  check('community_appeal_decisions_reason_length', sql`char_length(${t.reason}) BETWEEN 1 AND ${sql.raw(String(APPEAL_TEXT_MAX))}`),
  check('community_appeal_decisions_replacement_shape', sql`(${t.outcome} = 'modified') = (${t.replacementReasonCode} IS NOT NULL)`),
  check('community_appeal_decisions_replacement_valid', sql`${t.replacementReasonCode} IS NULL OR ${t.replacementReasonCode} IN (${list(NETWORK_REASON_CODES)})`),
]);
