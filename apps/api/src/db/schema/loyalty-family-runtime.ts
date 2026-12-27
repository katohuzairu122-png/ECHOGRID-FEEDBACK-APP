import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { businesses } from './businesses';
import { customers } from './customers';
import { loyaltyPrograms } from './loyalty-programs';

/**
 * D12-MASTER-R02 (migration 0213, NOT applied anywhere). Tenant-scoped persistence for the restricted loyalty family runtimes and the executing transition
 * service. Every table carries `business_id` (a coalition is owned by one business and shared only through explicit member consent). Ledger-style tables
 * (`loyalty_cashback_ledger`, `loyalty_coalition_liability_entries`) are append-only: a trigger refuses UPDATE and DELETE. None of these tables moves money;
 * cashback is a non-withdrawable store-credit record, subscriptions record a synthetic payment reference, coalition rows record consent and liability only.
 */
export const loyaltyFamilySettings = pgTable(
  'loyalty_family_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    family: text('family').notNull(),
    config: jsonb('config').notNull(),
    status: text('status').notNull().default('draft'),
    acceptedVersion: text('accepted_version'),
    activatedBy: uuid('activated_by'),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_family_settings_business_family_uq').on(t.businessId, t.family),
    check('loyalty_family_settings_family_check', sql`${t.family} IN ('referral','cashback','subscription','coalition')`),
    check('loyalty_family_settings_status_check', sql`${t.status} IN ('draft','active','paused')`),
    check('loyalty_family_settings_active_stamp', sql`(${t.status} = 'active') = (${t.activatedAt} IS NOT NULL) OR ${t.status} = 'paused'`),
  ],
);

export const loyaltyTransitionRuns = pgTable(
  'loyalty_transition_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    fromProgramId: uuid('from_program_id'),
    toProgramId: uuid('to_program_id').notNull(),
    status: text('status').notNull().default('previewed'),
    idempotencyKey: text('idempotency_key').notNull(),
    impact: jsonb('impact').notNull(),
    requestedBy: uuid('requested_by').notNull(),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    failureCode: text('failure_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.toProgramId, t.businessId], foreignColumns: [loyaltyPrograms.id, loyaltyPrograms.businessId], name: 'loyalty_transition_runs_to_programme_fk' }).onDelete('restrict'),
    uniqueIndex('loyalty_transition_runs_idempotency_uq').on(t.businessId, t.idempotencyKey),
    // One unfinished run per business: a second preview or approval cannot race the first.
    uniqueIndex('loyalty_transition_runs_one_open_uq').on(t.businessId).where(sql`${t.status} IN ('previewed','approved','executing')`),
    index('loyalty_transition_runs_business_idx').on(t.businessId, t.createdAt),
    check('loyalty_transition_runs_status_check', sql`${t.status} IN ('previewed','approved','executing','executed','failed')`),
  ],
);

export const loyaltyReferrals = pgTable(
  'loyalty_referrals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    referrerCustomerId: uuid('referrer_customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    inviteeCustomerId: uuid('invitee_customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    status: text('status').notNull().default('invited'),
    rejectReason: text('reject_reason'),
    attributedAt: timestamp('attributed_at', { withTimezone: true }),
    qualifiedAt: timestamp('qualified_at', { withTimezone: true }),
    rewardedAt: timestamp('rewarded_at', { withTimezone: true }),
    rewardPointsReferrer: integer('reward_points_referrer'),
    rewardPointsInvitee: integer('reward_points_invitee'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_referrals_code_uq').on(t.businessId, t.code),
    // One attribution per invitee per business: a customer can be referred once, never twice.
    uniqueIndex('loyalty_referrals_invitee_uq').on(t.businessId, t.inviteeCustomerId).where(sql`${t.inviteeCustomerId} IS NOT NULL AND ${t.status} <> 'rejected'`),
    index('loyalty_referrals_referrer_idx').on(t.businessId, t.referrerCustomerId),
    check('loyalty_referrals_status_check', sql`${t.status} IN ('invited','attributed','qualified','rewarded','rejected')`),
    check('loyalty_referrals_no_self_check', sql`${t.inviteeCustomerId} IS NULL OR ${t.inviteeCustomerId} <> ${t.referrerCustomerId}`),
    check('loyalty_referrals_reward_stamp', sql`(${t.status} = 'rewarded') = (${t.rewardedAt} IS NOT NULL)`),
  ],
);

export const loyaltyCashbackLedger = pgTable(
  'loyalty_cashback_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    entryType: text('entry_type').notNull(),
    /** Signed minor units: accrual > 0, redemption < 0, reversal has the opposite sign of the entry it reverses. */
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    reversesEntryId: uuid('reverses_entry_id'),
    reference: text('reference'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_cashback_ledger_idempotency_uq').on(t.businessId, t.idempotencyKey),
    // An entry can be reversed at most once.
    uniqueIndex('loyalty_cashback_ledger_reversal_uq').on(t.reversesEntryId).where(sql`${t.reversesEntryId} IS NOT NULL`),
    index('loyalty_cashback_ledger_customer_idx').on(t.businessId, t.customerId, t.createdAt),
    check('loyalty_cashback_ledger_type_check', sql`${t.entryType} IN ('accrual','redemption','reversal')`),
    check('loyalty_cashback_ledger_amount_check', sql`${t.amountMinor} <> 0 AND ((${t.entryType} = 'accrual' AND ${t.amountMinor} > 0) OR (${t.entryType} = 'redemption' AND ${t.amountMinor} < 0) OR ${t.entryType} = 'reversal')`),
    check('loyalty_cashback_ledger_reversal_ref', sql`(${t.entryType} = 'reversal') = (${t.reversesEntryId} IS NOT NULL)`),
  ],
);

export const loyaltyMembershipPlans = pgTable(
  'loyalty_membership_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    priceMinor: integer('price_minor').notNull(),
    currency: text('currency').notNull(),
    intervalDays: integer('interval_days').notNull(),
    benefits: jsonb('benefits').notNull().default(sql`'[]'::jsonb`),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_membership_plans_id_business_uq').on(t.id, t.businessId),
    index('loyalty_membership_plans_business_idx').on(t.businessId),
    check('loyalty_membership_plans_status_check', sql`${t.status} IN ('draft','active','retired')`),
    check('loyalty_membership_plans_values_check', sql`${t.priceMinor} >= 0 AND ${t.intervalDays} >= 1`),
  ],
);

export const loyaltyMemberships = pgTable(
  'loyalty_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    planId: uuid('plan_id').notNull(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('pending'),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    paymentReference: text('payment_reference'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.planId, t.businessId], foreignColumns: [loyaltyMembershipPlans.id, loyaltyMembershipPlans.businessId], name: 'loyalty_memberships_plan_business_fk' }).onDelete('restrict'),
    // One live membership per customer per business.
    uniqueIndex('loyalty_memberships_live_uq').on(t.businessId, t.customerId).where(sql`${t.status} IN ('pending','active','past_due')`),
    index('loyalty_memberships_business_idx').on(t.businessId, t.status),
    check('loyalty_memberships_status_check', sql`${t.status} IN ('pending','active','past_due','cancelled','expired')`),
  ],
);

export const loyaltyCoalitions = pgTable(
  'loyalty_coalitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerBusinessId: uuid('owner_business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('loyalty_coalitions_owner_idx').on(t.ownerBusinessId),
    check('loyalty_coalitions_status_check', sql`${t.status} IN ('draft','active','suspended')`),
  ],
);

export const loyaltyCoalitionMembers = pgTable(
  'loyalty_coalition_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    coalitionId: uuid('coalition_id').notNull().references(() => loyaltyCoalitions.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    state: text('state').notNull().default('invited'),
    shareBps: integer('share_bps'),
    consentedBy: uuid('consented_by'),
    consentedAt: timestamp('consented_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_coalition_members_uq').on(t.coalitionId, t.businessId),
    index('loyalty_coalition_members_business_idx').on(t.businessId),
    check('loyalty_coalition_members_state_check', sql`${t.state} IN ('invited','consented','withdrawn')`),
    check('loyalty_coalition_members_share_check', sql`${t.shareBps} IS NULL OR (${t.shareBps} >= 0 AND ${t.shareBps} <= 10000)`),
    check('loyalty_coalition_members_consent_check', sql`(${t.state} = 'consented') = (${t.consentedAt} IS NOT NULL) OR ${t.state} = 'withdrawn'`),
  ],
);

export const loyaltyCoalitionLiabilityEntries = pgTable(
  'loyalty_coalition_liability_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    coalitionId: uuid('coalition_id').notNull().references(() => loyaltyCoalitions.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    allocationKey: text('allocation_key').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    totalMinor: integer('total_minor').notNull(),
    shareBps: integer('share_bps').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('loyalty_coalition_liability_uq').on(t.coalitionId, t.allocationKey, t.businessId),
    index('loyalty_coalition_liability_business_idx').on(t.businessId, t.createdAt),
    check('loyalty_coalition_liability_amount_check', sql`${t.amountMinor} >= 0 AND ${t.totalMinor} >= 0`),
  ],
);
