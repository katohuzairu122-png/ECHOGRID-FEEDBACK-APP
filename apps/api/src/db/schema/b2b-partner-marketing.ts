import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { b2bPartnerships } from './b2b-network';
import { users } from './users';

/** Per-business, per-partnership consent for non-financial marketing proposals only. */
export const b2bPartnerMarketingPreferences = pgTable(
  'b2b_partner_marketing_preferences',
  {
    partnershipId: uuid('partnership_id').notNull(),
    consentingBusinessId: uuid('consenting_business_id').notNull(),
    businessAId: uuid('business_a_id').notNull(),
    businessBId: uuid('business_b_id').notNull(),
    status: text('status').notNull(),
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
    primaryKey({
      columns: [t.partnershipId, t.consentingBusinessId],
      name: 'b2b_partner_marketing_preferences_pk',
    }),
    uniqueIndex('b2b_partner_marketing_preferences_identity_uq').on(
      t.partnershipId,
      t.consentingBusinessId,
    ),
    foreignKey({
      name: 'b2b_partner_marketing_preferences_partnership_a_fk',
      columns: [t.partnershipId, t.businessAId],
      foreignColumns: [b2bPartnerships.id, b2bPartnerships.businessAId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'b2b_partner_marketing_preferences_partnership_b_fk',
      columns: [t.partnershipId, t.businessBId],
      foreignColumns: [b2bPartnerships.id, b2bPartnerships.businessBId],
    }).onDelete('restrict'),
    index('b2b_partner_marketing_preferences_status_idx').on(t.status, t.updatedAt),
    check(
      'b2b_partner_marketing_preferences_membership_check',
      sql`${t.businessAId} < ${t.businessBId} AND ${t.consentingBusinessId} IN (${t.businessAId}, ${t.businessBId})`,
    ),
    check(
      'b2b_partner_marketing_preferences_status_check',
      sql`${t.status} IN ('opted_in','opted_out')`,
    ),
    check(
      'b2b_partner_marketing_preferences_consent_check',
      sql`(${t.status} = 'opted_in' AND ${t.consentVersion} = 'b2b-partner-marketing-nonfinancial-v1' AND ${t.consentedByUserId} IS NOT NULL AND ${t.consentedAt} IS NOT NULL AND ${t.withdrawnByUserId} IS NULL AND ${t.withdrawnAt} IS NULL) OR (${t.status} = 'opted_out' AND ${t.consentVersion} IS NULL AND ${t.consentedByUserId} IS NULL AND ${t.consentedAt} IS NULL AND (${t.withdrawnByUserId} IS NULL) = (${t.withdrawnAt} IS NULL))`,
    ),
  ],
);

/** Append-only evidence for partner-marketing consent changes. */
export const b2bPartnerMarketingConsentEvents = pgTable(
  'b2b_partner_marketing_consent_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnershipId: uuid('partnership_id').notNull(),
    consentingBusinessId: uuid('consenting_business_id').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    eventType: text('event_type').notNull(),
    consentVersion: text('consent_version'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'b2b_partner_marketing_consent_events_preference_fk',
      columns: [t.partnershipId, t.consentingBusinessId],
      foreignColumns: [
        b2bPartnerMarketingPreferences.partnershipId,
        b2bPartnerMarketingPreferences.consentingBusinessId,
      ],
    }).onDelete('restrict'),
    index('b2b_partner_marketing_consent_events_preference_idx').on(
      t.partnershipId,
      t.consentingBusinessId,
      t.createdAt,
      t.id,
    ),
    check(
      'b2b_partner_marketing_consent_events_type_check',
      sql`(${t.eventType} = 'opted_in' AND ${t.consentVersion} = 'b2b-partner-marketing-nonfinancial-v1') OR (${t.eventType} = 'withdrawn' AND ${t.consentVersion} IS NULL)`,
    ),
  ],
);
