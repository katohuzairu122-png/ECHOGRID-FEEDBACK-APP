import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { customers } from './customers';
import { loyaltyPurchaseEvents } from './loyalty-purchase-events';

/**
 * CCP-FINAL-02 promotion persistence (migration 0131, NOT applied anywhere). A promotion's DEFINITION (parsed by `loyalty/promotions/promotion.ts`) is immutable once
 * it leaves draft. An award RECORD is the attribution of extra points to one customer and one purchase by one promotion: unique per (business, award key) and per
 * (promotion, purchase), so a replay can never award twice. A record is only ever reversed (a refunded or reversed purchase), which frees its cap and budget use. No
 * row is deleted. A record is only created when the overlay engine approved it under an APPROVED policy; none is approved today, so nothing is recorded in practice.
 * Recording an attribution does not credit the loyalty ledger: whether an overlay is added to or replaces programme earning is an unresolved Owner decision.
 */
export const PROMOTION_STATUSES = ['draft', 'active', 'paused', 'ended'] as const;

export const promotions = pgTable(
  'promotions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('promotions_business_status_idx').on(t.businessId, t.status),
    check('promotions_status_check', sql`${t.status} IN ('draft', 'active', 'paused', 'ended')`),
    check('promotions_kind_check', sql`${t.kind} IN ('points_multiplier', 'fixed_bonus')`),
    check('promotions_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
  ],
);

export const promotionAwardRecords = pgTable(
  'promotion_award_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    promotionId: uuid('promotion_id').notNull().references(() => promotions.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    sourcePurchaseId: uuid('source_purchase_id').notNull().references(() => loyaltyPurchaseEvents.id, { onDelete: 'restrict' }),
    awardKey: text('award_key').notNull(),
    points: integer('points').notNull(),
    policyVersion: integer('policy_version').notNull(),
    status: text('status').notNull().default('active'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('promotion_award_records_business_key_uq').on(t.businessId, t.awardKey),
    uniqueIndex('promotion_award_records_promotion_purchase_uq').on(t.promotionId, t.sourcePurchaseId),
    index('promotion_award_records_promotion_customer_idx').on(t.promotionId, t.customerId, t.status),
    index('promotion_award_records_purchase_idx').on(t.sourcePurchaseId),
    check('promotion_award_records_points_check', sql`${t.points} BETWEEN 1 AND 1000000`),
    check('promotion_award_records_status_check', sql`${t.status} IN ('active', 'reversed') AND ((${t.status} = 'reversed') = (${t.reversedAt} IS NOT NULL))`),
  ],
);
