import { pgTable, uuid, text, integer, timestamp, index, unique, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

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

