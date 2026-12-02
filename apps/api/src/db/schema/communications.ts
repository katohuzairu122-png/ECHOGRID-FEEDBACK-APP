import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { customers } from './customers';

/**
 * CONT-12 communications persistence (migration 0127, NOT applied anywhere). Business-to-customer campaigns with synthetic delivery only.
 * - `communication_policies`: the business's OWN frequency limit and enabled channels. There is no default row: without one, marketing is never sent.
 * - `communication_suppressions`: append-only opt-outs/bounces. A suppression is never lifted by a row change (a fresh, explicit consent is the only way back, and
 *   the delivery gate still checks suppression first), so it is never updated or deleted.
 * - `communication_campaigns`: content and audience are immutable once a campaign leaves draft.
 * - `communication_deliveries`: one row per (campaign, customer) (recipient deduplication) and the delivery audit history. Never deleted.
 * Consent itself is NOT stored here: it reuses `consent_grants` (purpose 'marketing', scope = channel).
 */
export const COMMUNICATION_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'sending', 'completed', 'cancelled'] as const;
export const DELIVERY_STATUSES = ['queued', 'sent', 'blocked', 'failed', 'cancelled'] as const;
export const SUPPRESSION_REASONS = ['opt_out', 'bounce', 'complaint', 'manual'] as const;

export const communicationPolicies = pgTable(
  'communication_policies',
  {
    businessId: uuid('business_id').primaryKey().references(() => businesses.id, { onDelete: 'restrict' }),
    frequencyMax: integer('frequency_max').notNull(),
    frequencyWindowHours: integer('frequency_window_hours').notNull(),
    enabledChannels: text('enabled_channels').array().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('communication_policies_max_check', sql`${t.frequencyMax} BETWEEN 1 AND 50`),
    check('communication_policies_window_check', sql`${t.frequencyWindowHours} BETWEEN 1 AND 720`),
    check('communication_policies_channels_check', sql`${t.enabledChannels} <@ ARRAY['email', 'sms', 'whatsapp']::text[]`),
  ],
);

export const communicationSuppressions = pgTable(
  'communication_suppressions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('communication_suppressions_uq').on(t.businessId, t.customerId, t.channel),
    check('communication_suppressions_channel_check', sql`${t.channel} IN ('email', 'sms', 'whatsapp')`),
    check('communication_suppressions_reason_check', sql`${t.reason} IN ('opt_out', 'bounce', 'complaint', 'manual')`),
  ],
);

export const communicationCampaigns = pgTable(
  'communication_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    channel: text('channel').notNull(),
    subject: text('subject'),
    body: text('body').notNull(),
    audience: jsonb('audience').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('draft'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('communication_campaigns_business_status_idx').on(t.businessId, t.status),
    index('communication_campaigns_due_idx').on(t.scheduledFor).where(sql`${t.status} = 'scheduled'`),
    check('communication_campaigns_status_check', sql`${t.status} IN ('draft', 'scheduled', 'sending', 'completed', 'cancelled')`),
    check('communication_campaigns_channel_check', sql`${t.channel} IN ('email', 'sms', 'whatsapp')`),
    check('communication_campaigns_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('communication_campaigns_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
    check('communication_campaigns_subject_check', sql`${t.subject} IS NULL OR char_length(${t.subject}) BETWEEN 1 AND 120`),
  ],
);

export const communicationDeliveries = pgTable(
  'communication_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id').notNull().references(() => communicationCampaigns.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('queued'),
    blockReasons: text('block_reasons').array(),
    attempts: integer('attempts').notNull().default(0),
    providerRef: text('provider_ref'),
    queuedAt: timestamp('queued_at', { withTimezone: true }).notNull().defaultNow(),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('communication_deliveries_campaign_customer_uq').on(t.campaignId, t.customerId),
    index('communication_deliveries_business_sent_idx').on(t.businessId, t.finishedAt),
    index('communication_deliveries_customer_idx').on(t.businessId, t.customerId, t.finishedAt),
    check('communication_deliveries_status_check', sql`${t.status} IN ('queued', 'sent', 'blocked', 'failed', 'cancelled')`),
    check('communication_deliveries_attempts_check', sql`${t.attempts} BETWEEN 0 AND 5`),
    check('communication_deliveries_finished_check', sql`(${t.status} = 'queued') = (${t.finishedAt} IS NULL)`),
  ],
);
