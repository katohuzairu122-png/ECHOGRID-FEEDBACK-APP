import { pgTable, uuid, text, integer, timestamp, index, unique, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';

export const govEngSupportCases = pgTable('gov_eng_support_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  sourceKind: text('source_kind').notNull(),
  actorId: uuid('actor_id').notNull(),
  requestId: uuid('request_id').notNull(),
  businessId: uuid('business_id').references(() => businesses.id, { onDelete: 'restrict' }),
  category: text('category').notNull(),
  traceId: uuid('trace_id'),
  status: text('status').notNull().default('open'),
  revision: integer('revision').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('gov_eng_support_queue_idx').on(t.status, t.createdAt, t.id),
  unique('gov_eng_support_cases_source_kind_actor_id_request_id_key').on(t.sourceKind, t.actorId, t.requestId),
  check('gov_eng_support_cases_source_kind_check', sql`${t.sourceKind} IN ('customer','business')`),
  check('gov_eng_support_cases_category_check', sql`${t.category} IN ('technical_issue','loyalty_issue','business_conduct','account_help','other')`),
  check('gov_eng_support_cases_status_check', sql`${t.status} IN ('open','triaged','escalated','resolved')`),
  check('gov_eng_support_cases_revision_check', sql`${t.revision} BETWEEN 0 AND 3`),
  check('gov_eng_support_cases_business_scope_check', sql`${t.sourceKind} <> 'business' OR ${t.businessId} IS NOT NULL`),
  check('gov_eng_support_cases_conduct_scope_check', sql`${t.category} <> 'business_conduct' OR (${t.sourceKind}='customer' AND ${t.businessId} IS NOT NULL)`),
]);

export const govEngSupportCaseEvents = pgTable('gov_eng_support_case_events', {
  caseId: uuid('case_id').notNull().references(() => govEngSupportCases.id, { onDelete: 'restrict' }),
  revision: integer('revision').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ name: 'gov_eng_support_case_events_pkey', columns: [t.caseId, t.revision] }),
  check('gov_eng_support_case_events_revision_check', sql`${t.revision} BETWEEN 0 AND 3`),
  check('gov_eng_support_case_events_transition_check', sql`(${t.revision}=0 AND ${t.fromStatus} IS NULL AND ${t.toStatus}='open') OR (${t.revision}>0 AND ${t.fromStatus} IS NOT NULL AND ((${t.fromStatus}='open' AND ${t.toStatus}='triaged') OR (${t.fromStatus}='triaged' AND ${t.toStatus} IN ('escalated','resolved')) OR (${t.fromStatus}='escalated' AND ${t.toStatus}='resolved')))`),
]);


export const govEngSupportAppeals = pgTable('gov_eng_support_appeals', {
  id: uuid('id').primaryKey().defaultRandom(),
  caseId: uuid('case_id').notNull().references(() => govEngSupportCases.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  status: text('status').default('submitted').notNull(),
  revision: integer('revision').default(0).notNull(),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'restrict' }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [
  unique('gov_eng_support_appeals_case_id_key').on(t.caseId),
  check('gov_eng_support_appeals_reason_check', sql`${t.reason} IN ('decision_error','missing_evidence','conflict_of_interest')`),
  check('gov_eng_support_appeals_status_check', sql`${t.status} IN ('submitted','upheld','review_required')`),
  check('gov_eng_support_appeals_revision_check', sql`${t.revision} IN (0,1)`),
  check('gov_eng_support_appeals_shape_check', sql`(${t.status}='submitted' AND ${t.revision}=0 AND ${t.reviewedBy} IS NULL AND ${t.reviewedAt} IS NULL) OR (${t.status}<>'submitted' AND ${t.revision}=1 AND ${t.reviewedBy} IS NOT NULL AND ${t.reviewedAt} IS NOT NULL)`),
]);

export const govEngComplaints = pgTable('gov_eng_complaints', {
  id: uuid('id').primaryKey().defaultRandom(),
  reporterKind: text('reporter_kind').notNull(),
  reporterId: uuid('reporter_id').notNull(),
  requestId: uuid('request_id').notNull(),
  targetUserId: uuid('target_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  targetKind: text('target_kind').notNull(),
  reason: text('reason').notNull(),
  evidenceRef: uuid('evidence_ref'),
  status: text('status').default('open').notNull(),
  assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'restrict' }),
  revision: integer('revision').default(0).notNull(),
  outcome: text('outcome'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [
  unique('gov_eng_complaints_reporter_kind_reporter_id_request_id_key').on(t.reporterKind, t.reporterId, t.requestId),
  check('gov_eng_complaints_reporter_kind_check', sql`${t.reporterKind} IN ('customer','staff')`),
  check('gov_eng_complaints_target_kind_check', sql`${t.targetKind} IN ('platform_admin','engineering')`),
  check('gov_eng_complaints_reason_check', sql`${t.reason} IN ('abuse_of_authority','conflict_of_interest','security_concern','other')`),
  check('gov_eng_complaints_status_check', sql`${t.status} IN ('open','assigned','investigating','resolved')`),
  check('gov_eng_complaints_revision_check', sql`${t.revision} BETWEEN 0 AND 100`),
  check('gov_eng_complaints_conflict_check', sql`(${t.reporterKind}<>'staff' OR ${t.reporterId}<>${t.targetUserId}) AND (${t.assignedTo} IS NULL OR (${t.assignedTo}<>${t.targetUserId} AND ${t.assignedTo}<>${t.reporterId}))`),
  check('gov_eng_complaints_shape_check', sql`(${t.status}='open' AND ${t.revision}=0 AND ${t.assignedTo} IS NULL AND ${t.outcome} IS NULL) OR (${t.status} IN ('assigned','investigating') AND ${t.revision}>0 AND ${t.assignedTo} IS NOT NULL AND ${t.outcome} IS NULL) OR (${t.status}='resolved' AND ${t.revision}>0 AND ${t.assignedTo} IS NOT NULL AND ${t.outcome} IS NOT NULL AND ${t.outcome} IN ('substantiated','not_substantiated','further_review'))`),
]);

export const govEngComplaintEvents = pgTable('gov_eng_complaint_events', {
  complaintId: uuid('complaint_id').notNull().references(() => govEngComplaints.id, { onDelete: 'restrict' }),
  revision: integer('revision').notNull(),
  actorId: uuid('actor_id').notNull(),
  action: text('action').notNull(),
  status: text('status').notNull(),
  assignedTo: uuid('assigned_to'),
  outcome: text('outcome'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [
  primaryKey({ name: 'gov_eng_complaint_events_pkey', columns: [t.complaintId, t.revision] }),
  check('gov_eng_complaint_events_revision_check', sql`${t.revision} BETWEEN 0 AND 100`),
  check('gov_eng_complaint_events_action_check', sql`${t.action} IN ('submitted','assigned','reassigned','investigating','resolved')`),
  check('gov_eng_complaint_events_status_check', sql`${t.status} IN ('open','assigned','investigating','resolved')`),
]);
