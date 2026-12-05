import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Transaction } from '../db/client';
import { businessCustomerMemberships } from '../db/schema/business-customer-memberships';
import { businessSubscriptions } from '../db/schema/business-subscriptions';
import { subscriptionPlans } from '../db/schema/subscription-plans';
import { AppError } from '../lib/errors';

/**
 * Owner ruling 2026-12-05 (master directive D6/D7, "Use 30 and 150"): the Starter plan allows 150 UNIQUE enrolled customers per business, across every branch,
 * programme and QR code. Its OWN switch (default off; only the exact string "true" enforces), independent of ENTITLEMENT_ENFORCEMENT_ENABLED.
 *
 * - Authoritative count: `business_customer_memberships` is unique per (customer, business), so visiting branches, joining programmes or scanning several QR
 *   codes never consumes a second position. `pending`, `active` and `suspended` memberships hold a position; `left`, `business_exited` and `closed` free it.
 * - Only Starter is enforced. The proposed higher-plan values below are PREPARED, NOT ENFORCED until the Owner confirms them; a plan with no stated value
 *   (free, enterprise, unknown) is not capped by this check and is never described as unlimited.
 * - Existing relationships are never removed: a business already above its limit keeps every customer; only NEW positions are refused. A customer who
 *   already holds an active membership is not a new position (the idempotent retry path never reaches this check).
 * - No automatic charge or upgrade: the refusal only says that a higher plan is needed.
 */
export const STARTER_PLAN_KEY = 'starter';
export const STARTER_CUSTOMER_CAPACITY = 150;
/** Proposed, not enforced (Owner: "do not enforce the proposed higher-plan limits until specifically confirmed"). */
export const PREPARED_CUSTOMER_CAPACITY: Readonly<Record<string, number>> = Object.freeze({ growth: 1000, business: 5000 });
export const CAPACITY_HOLDING_STATUSES = ['pending', 'active', 'suspended'] as const;
export const STARTER_CAPACITY_ENFORCEMENT_KEY = 'STARTER_CAPACITY_ENFORCEMENT_ENABLED';

export const isStarterCapacityEnforced = (env: { STARTER_CAPACITY_ENFORCEMENT_ENABLED?: string | undefined }): boolean => env.STARTER_CAPACITY_ENFORCEMENT_ENABLED === 'true';

/** The limit that is ENFORCED for a plan, or null when none is enforced. Never "unlimited": null means "not capped by this check". */
export function enforcedCapacity(planKey: string | null | undefined): number | null {
  return planKey === STARTER_PLAN_KEY ? STARTER_CUSTOMER_CAPACITY : null;
}

export type CapacityLevel = 'ok' | 'warning' | 'upgrade_recommended' | 'prominent_warning' | 'reached';

/**
 * Warning thresholds at 80% / 90% / 95% / 100% of the limit, in integer arithmetic (ceil). The directive stated 80/90/95/100 for a cap of 100; for 150 the
 * same percentages give 120 / 135 / 143 / 150. Proposed pending Owner confirmation of the exact numbers.
 */
export function capacityThresholds(limit: number): { warning: number; upgrade: number; prominent: number; reached: number } {
  const at = (pct: number) => Math.ceil((limit * pct) / 100);
  return { warning: at(80), upgrade: at(90), prominent: at(95), reached: limit };
}

export function capacityLevel(count: number, limit: number): CapacityLevel {
  const t = capacityThresholds(limit);
  if (count >= t.reached) return 'reached';
  if (count >= t.prominent) return 'prominent_warning';
  if (count >= t.upgrade) return 'upgrade_recommended';
  if (count >= t.warning) return 'warning';
  return 'ok';
}

/** A new position is allowed only while the current holders are strictly below the limit (150 holders: the 151st is refused). */
export const canAddCustomer = (count: number, limit: number): boolean => count < limit;

/** Current number of capacity-holding memberships (the same definition the enrolment check uses). */
export async function countCapacityHolders(db: Db, businessId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(businessCustomerMemberships)
    .where(and(eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.isDeleted, false), inArray(businessCustomerMemberships.status, [...CAPACITY_HOLDING_STATUSES])));
  return row?.n ?? 0;
}

/**
 * Call inside the join transaction BEFORE a new or returning membership is written. Serialises on the business (a per-business transaction lock, so two
 * different customers joining at once cannot both take the last position), counts holders, and refuses with 409 `CUSTOMER_CAPACITY_REACHED`.
 */
export async function assertEnrollmentCapacity(tx: Transaction, businessId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`business_customer_capacity:${businessId}`}, 0))`);
  const [plan] = await tx.select({ planKey: subscriptionPlans.key }).from(businessSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, businessSubscriptions.planId)).where(eq(businessSubscriptions.businessId, businessId)).limit(1);
  const limit = enforcedCapacity(plan?.planKey);
  if (limit === null) return;
  const holders = await countCapacityHolders(tx, businessId);
  if (!canAddCustomer(holders, limit)) {
    throw new AppError('This business has reached the customer limit of its current plan and cannot enrol new customers right now. Please try again later.', 409, 'CUSTOMER_CAPACITY_REACHED');
  }
}
