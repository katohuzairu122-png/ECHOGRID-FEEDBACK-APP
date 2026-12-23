import { pgTable, uuid, text, integer, bigint, boolean, jsonb, timestamp, index, uniqueIndex, unique, foreignKey, check } from 'drizzle-orm/pg-core';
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
    check('tcsa_publications_status_valid', sql`${t.status} IN ('draft','pending_screening','pending_review','approved','active','suspended','expired','rejected','closed')`),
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

/**
 * TCSA-06-R01 native product promotions (migration 0200). An APPEND-ONLY ledger of merchant-attested product sales and their reversals. The evidence class is
 * MERCHANT_ATTESTED: a cashier of the business confirmed the sale at the counter; it is never presented as POS or Digital Commerce evidence. Allocation is the net of
 * sale units minus reversal units, counted under the publication row lock. Tentaship carries no liability (the business funds the whole discount).
 */
export const tcsaProductSales = pgTable(
  'tcsa_product_sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    publicationId: uuid('publication_id').notNull(),
    ticketId: uuid('ticket_id').references(() => tcsaTickets.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull(),
    actorUserId: uuid('actor_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    reversesId: uuid('reverses_id'),
    units: integer('units').notNull(),
    regularUnitMinor: bigint('regular_unit_minor', { mode: 'number' }).notNull(),
    promoUnitMinor: bigint('promo_unit_minor', { mode: 'number' }).notNull(),
    discountMinor: bigint('discount_minor', { mode: 'number' }).notNull(),
    payableMinor: bigint('payable_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    evidenceClass: text('evidence_class').notNull().default('MERCHANT_ATTESTED'),
    reason: text('reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.publicationId, t.businessId], foreignColumns: [tcsaPublications.id, tcsaPublications.businessId], name: 'tcsa_product_sales_publication_tenant_fk' }).onDelete('restrict'),
    uniqueIndex('tcsa_product_sales_key_uq').on(t.businessId, t.idempotencyKey),
    uniqueIndex('tcsa_product_sales_reverses_uq').on(t.reversesId),
    index('tcsa_product_sales_publication_idx').on(t.publicationId, t.customerId),
    check('tcsa_product_sales_kind_valid', sql`${t.kind} IN ('sale','reversal')`),
    check('tcsa_product_sales_shape', sql`(${t.kind} = 'sale' AND ${t.reversesId} IS NULL AND ${t.ticketId} IS NOT NULL) OR (${t.kind} = 'reversal' AND ${t.reversesId} IS NOT NULL AND ${t.reason} IS NOT NULL)`),
    check('tcsa_product_sales_units_positive', sql`${t.units} > 0`),
    check('tcsa_product_sales_amounts', sql`${t.regularUnitMinor} >= ${t.promoUnitMinor} AND ${t.promoUnitMinor} >= 0 AND ${t.discountMinor} >= 0 AND ${t.payableMinor} >= 0`),
    check('tcsa_product_sales_evidence_class', sql`${t.evidenceClass} IN ('MERCHANT_ATTESTED','POS_VERIFIED','COMMERCE_VERIFIED')`),
  ],
);

export const TCSA_REVIEW_KINDS = ['screening', 'approval', 'rejection', 'suspension'] as const;

/**
 * TCSA-09: append-only publication review evidence (migration 0201). `screening` rows are automated (no reviewer) and carry the screening verdict and
 * canonical result digest; `approval`, `rejection` and `suspension` rows are human platform decisions. One decision per reviewer and publication; a reviewer
 * can never be the publisher. A network publication goes live only with two distinct approvals (enforced again by a database trigger).
 */
export const tcsaPublicationReviews = pgTable(
  'tcsa_publication_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    publicationId: uuid('publication_id').notNull(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    reviewerId: uuid('reviewer_id').references(() => users.id, { onDelete: 'restrict' }),
    outcome: text('outcome').notNull(),
    reasonCode: text('reason_code'),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.publicationId, t.businessId], foreignColumns: [tcsaPublications.id, tcsaPublications.businessId], name: 'tcsa_publication_reviews_publication_tenant_fk' }).onDelete('restrict'),
    uniqueIndex('tcsa_publication_reviews_reviewer_uq').on(t.publicationId, t.reviewerId).where(sql`${t.reviewerId} IS NOT NULL`),
    index('tcsa_publication_reviews_publication_idx').on(t.publicationId, t.createdAt),
    check('tcsa_publication_reviews_kind_valid', sql`${t.kind} IN ('screening','approval','rejection','suspension')`),
    check('tcsa_publication_reviews_reviewer_shape', sql`(${t.kind} = 'screening') = (${t.reviewerId} IS NULL)`),
  ],
);

/**
 * TCSA-09E: the customer's own discovery preferences (migration 0201). Both default to OFF: a customer must opt in before offers from businesses they have not
 * joined can be shown. Discovery never authorizes a communication; external promotional messages keep their own explicit consent.
 */
export const tcsaDiscoveryPreferences = pgTable('tcsa_discovery_preferences', {
  customerId: uuid('customer_id').primaryKey().references(() => customers.id, { onDelete: 'cascade' }),
  discoverCommunity: boolean('discover_community').notNull().default(false),
  discoverNetwork: boolean('discover_network').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
