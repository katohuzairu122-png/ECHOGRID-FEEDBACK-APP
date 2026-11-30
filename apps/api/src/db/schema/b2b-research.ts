import {
  pgTable,
  uuid,
  text,
  timestamp,
  index,
  primaryKey,
  check,
  jsonb,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';
import { surveyVersions } from './surveys';

/**
 * S9-D13 research invitation preference. This records only whether a business
 * wants to be invited to separately approved research. It does not authorize
 * access to surveys, customer responses, or publication of research results.
 */
export const b2bResearchParticipations = pgTable(
  'b2b_research_participations',
  {
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('opted_out'),
    consentVersion: text('consent_version'),
    consentedByUserId: uuid('consented_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    consentedAt: timestamp('consented_at', { withTimezone: true }),
    withdrawnByUserId: uuid('withdrawn_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId], name: 'b2b_research_participations_pk' }),
    index('b2b_research_participations_status_idx').on(t.status, t.updatedAt),
    check('b2b_research_participations_status_check', sql`${t.status} IN ('opted_in','opted_out')`),
    check(
      'b2b_research_participations_consent_evidence_check',
      sql`(${t.status} = 'opted_in' AND ${t.consentVersion} = 'b2b-research-invitations-v1' AND ${t.consentedByUserId} IS NOT NULL AND ${t.consentedAt} IS NOT NULL AND ${t.withdrawnByUserId} IS NULL AND ${t.withdrawnAt} IS NULL) OR (${t.status} = 'opted_out' AND ${t.consentVersion} IS NULL AND ${t.consentedByUserId} IS NULL AND ${t.consentedAt} IS NULL AND (${t.withdrawnByUserId} IS NULL) = (${t.withdrawnAt} IS NULL))`,
    ),
  ],
);

/** Append-only evidence for each business opt-in or withdrawal. */
export const b2bResearchConsentEvents = pgTable(
  'b2b_research_consent_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    eventType: text('event_type').notNull(),
    consentVersion: text('consent_version'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('b2b_research_consent_events_business_idx').on(t.businessId, t.createdAt, t.id),
    check(
      'b2b_research_consent_events_type_check',
      sql`(${t.eventType} = 'opted_in' AND ${t.consentVersion} = 'b2b-research-invitations-v1') OR (${t.eventType} = 'withdrawn' AND ${t.consentVersion} IS NULL)`,
    ),
  ],
);

/** A platform-owned published survey version offered to opted-in B2B businesses. */
export const b2bResearchRequests = pgTable(
  'b2b_research_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    surveyVersionId: uuid('survey_version_id')
      .notNull()
      .references(() => surveyVersions.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    invitationConsentVersion: text('invitation_consent_version').notNull(),
    status: text('status').notNull().default('draft'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    openedAt: timestamp('opened_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    reportJson: jsonb('report_json').$type<Record<string, unknown> | null>(),
    reportCreatedAt: timestamp('report_created_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('b2b_research_requests_status_idx').on(t.status, t.openedAt),
    uniqueIndex('b2b_research_requests_version_report_uq')
      .on(t.surveyVersionId)
      .where(sql`${t.reportJson} IS NOT NULL`),
    check('b2b_research_requests_status_check', sql`${t.status} IN ('draft','open','closed')`),
    check(
      'b2b_research_requests_title_check',
      sql`char_length(btrim(${t.title})) BETWEEN 1 AND 160`,
    ),
    check(
      'b2b_research_requests_consent_version_check',
      sql`${t.invitationConsentVersion} = 'b2b-research-invitations-v1'`,
    ),
    check(
      'b2b_research_requests_opened_check',
      sql`${t.status} NOT IN ('open','closed') OR ${t.openedAt} IS NOT NULL`,
    ),
    check(
      'b2b_research_requests_closed_check',
      sql`${t.status} <> 'closed' OR ${t.closedAt} IS NOT NULL`,
    ),
    check(
      'b2b_research_requests_report_check',
      sql`(${t.reportJson} IS NULL) = (${t.reportCreatedAt} IS NULL)`,
    ),
  ],
);

/** Confidential business answers. No route returns this table's rows or payloads. */
export const b2bResearchResponses = pgTable(
  'b2b_research_responses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => b2bResearchRequests.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    submittedByUserId: uuid('submitted_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    consentVersion: text('consent_version').notNull(),
    answers: jsonb('answers').$type<Record<string, string | number | boolean> | null>(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('b2b_research_responses_request_business_uq').on(t.requestId, t.businessId),
    index('b2b_research_responses_request_idx').on(t.requestId, t.withdrawnAt),
    check(
      'b2b_research_responses_consent_check',
      sql`${t.consentVersion} = 'b2b-research-response-v1'`,
    ),
    check(
      'b2b_research_responses_withdrawal_check',
      sql`(${t.withdrawnAt} IS NULL AND ${t.answers} IS NOT NULL) OR (${t.withdrawnAt} IS NOT NULL AND ${t.answers} IS NULL)`,
    ),
  ],
);

/** Append-only lifecycle evidence; answers are deliberately excluded. */
export const b2bResearchRequestEvents = pgTable(
  'b2b_research_request_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => b2bResearchRequests.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    eventType: text('event_type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('b2b_research_request_events_request_idx').on(t.requestId, t.createdAt, t.id),
    check(
      'b2b_research_request_events_type_check',
      sql`${t.eventType} IN ('created','opened','closed','report_released')`,
    ),
  ],
);
