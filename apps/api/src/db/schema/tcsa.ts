import { pgTable, uuid, text, integer, bigint, jsonb, timestamp, index, uniqueIndex, unique, foreignKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { customers } from './customers';
import { users } from './users';
import { surveys } from './surveys';
import { businessSegments } from './business-segments';
import { loyaltyPurchaseEvents } from './loyalty-purchase-events';

/**
 * TCSA-01..08 commercial campaign persistence (migration 0199, NOT applied to any shared database; the routes stay closed behind TCSA_COMMERCIAL_ENABLED).
 * One merchant-funded foundation: Tentaship never funds, reimburses or carries a promotional reward (tentashipLiabilityMinor is always 0).
 * - tcsa_usage_events: append-only usage metering, unique per (business, idempotency key), counted per billing period and capability.
 * - tcsa_publications: an IMMUTABLE publication of a survey, a campaign or both (only `status` and `closed_at` may change). Network, community and public audiences
 *   stay `pending_review` (the MEDIA-01 two-approver path owns their release); only business-member and own-segment audiences are `active`.
 * - tcsa_tickets / tcsa_ticket_redemptions / tcsa_evidence_consumptions: the customer's ticket, its single redemption per merchant purchase, and evidence used once.
 */
export const TCSA_CAPABILITIES = ['survey_publish', 'campaign_publish', 'campaign_trial', 'referral_ticket', 'product_promotion', 'combined_campaign', 'usage_expansion'] as const;
export const TCSA_AUDIENCES = ['business', 'community', 'network', 'public', 'segment'] as const;
export const TCSA_PUBLICATION_STATUSES = ['pending_review', 'active', 'closed'] as const;
export const TCSA_TICKET_STATES = ['claimed', 'active', 'redeemed', 'expired', 'revoked'] as const;

export const tcsaUsageEvents = pgTable(
  'tcsa_usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    capability: text('capability').notNull(),
    units: integer('units').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    period: text('period').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tcsa_usage_events_business_key_uq').on(t.businessId, t.idempotencyKey),
    index('tcsa_usage_events_period_idx').on(t.businessId, t.period, t.capability),
    check('tcsa_usage_events_units_positive', sql`${t.units} > 0`),
    check('tcsa_usage_events_capability_valid', sql`${t.capability} IN ('survey_publish','campaign_publish','campaign_trial','referral_ticket','product_promotion','combined_campaign','usage_expansion')`),
  ],
);

export const tcsaPublications = pgTable(
  'tcsa_publications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    audience: text('audience').notNull(),
    segmentId: uuid('segment_id').references(() => businessSegments.id, { onDelete: 'restrict' }),
    surveyId: uuid('survey_id').references(() => surveys.id, { onDelete: 'restrict' }),
    template: text('template'),
    campaignVersion: integer('campaign_version'),
    /** The compiled, validated campaign terms (policy.ts `Terms`); immutable. */
    terms: jsonb('terms').$type<Record<string, unknown>>(),
    status: text('status').notNull(),
    createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    unique('tcsa_publications_id_business_uq').on(t.id, t.businessId),
    index('tcsa_publications_business_status_idx').on(t.businessId, t.status),
    check('tcsa_publications_audience_valid', sql`${t.audience} IN ('business','community','network','public','segment')`),
    check('tcsa_publications_status_valid', sql`${t.status} IN ('pending_review','active','closed')`),
    check('tcsa_publications_segment_shape', sql`(${t.audience} = 'segment') = (${t.segmentId} IS NOT NULL)`),
    check('tcsa_publications_content_present', sql`${t.surveyId} IS NOT NULL OR ${t.terms} IS NOT NULL`),
    check('tcsa_publications_campaign_shape', sql`(${t.terms} IS NULL) = (${t.template} IS NULL) AND (${t.terms} IS NULL) = (${t.campaignVersion} IS NULL)`),
    check('tcsa_publications_closed_shape', sql`(${t.status} = 'closed') = (${t.closedAt} IS NOT NULL)`),
  ],
);

export const tcsaTickets = pgTable(
  'tcsa_tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    publicationId: uuid('publication_id').notNull(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    state: text('state').notNull().default('claimed'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
  },
  (t) => [
    foreignKey({ columns: [t.publicationId, t.businessId], foreignColumns: [tcsaPublications.id, tcsaPublications.businessId], name: 'tcsa_tickets_publication_tenant_fk' }).onDelete('restrict'),
    unique('tcsa_tickets_id_publication_uq').on(t.id, t.publicationId),
    index('tcsa_tickets_publication_customer_idx').on(t.publicationId, t.customerId, t.state),
    index('tcsa_tickets_customer_idx').on(t.customerId, t.businessId),
    check('tcsa_tickets_state_valid', sql`${t.state} IN ('claimed','active','redeemed','expired','revoked')`),
    check('tcsa_tickets_timestamps_shape', sql`(${t.state} <> 'redeemed' OR ${t.redeemedAt} IS NOT NULL) AND (${t.state} NOT IN ('active','redeemed') OR ${t.activatedAt} IS NOT NULL)`),
  ],
);

export const tcsaTicketRedemptions = pgTable(
  'tcsa_ticket_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id').notNull().references(() => tcsaTickets.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    purchaseId: uuid('purchase_id').notNull().references(() => loyaltyPurchaseEvents.id, { onDelete: 'restrict' }),
    discountMinor: bigint('discount_minor', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tcsa_ticket_redemptions_ticket_uq').on(t.ticketId),
    uniqueIndex('tcsa_ticket_redemptions_purchase_uq').on(t.businessId, t.purchaseId),
    check('tcsa_ticket_redemptions_discount_positive', sql`${t.discountMinor} > 0`),
  ],
);

export const tcsaEvidenceConsumptions = pgTable(
  'tcsa_evidence_consumptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    publicationId: uuid('publication_id').notNull().references(() => tcsaPublications.id, { onDelete: 'restrict' }),
    ticketId: uuid('ticket_id').notNull().references(() => tcsaTickets.id, { onDelete: 'restrict' }),
    evidenceKind: text('evidence_kind').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tcsa_evidence_consumptions_once_uq').on(t.publicationId, t.evidenceKind, t.evidenceId),
    check('tcsa_evidence_consumptions_kind_valid', sql`${t.evidenceKind} IN ('referral','purchase','survey','community')`),
  ],
);
