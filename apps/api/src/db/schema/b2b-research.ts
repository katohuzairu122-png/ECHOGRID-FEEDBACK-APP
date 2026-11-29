import { pgTable, uuid, text, timestamp, index, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';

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
