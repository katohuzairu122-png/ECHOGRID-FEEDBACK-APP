import { createMiddleware } from 'hono/factory';
import { eq } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { businessSubscriptions } from '../db/schema/business-subscriptions';
import { subscriptionPlans } from '../db/schema/subscription-plans';
import { AppError } from '../lib/errors';
import type { TenantVariables } from '../middleware/tenant-context';
import { subscriptionState } from '../communications/campaign';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { evaluateFeature, type GateDecision, type GatedFeature, type PlanEntitlements } from './entitlement-gate';

/**
 * CONT-19: route-level entitlement enforcement. Its OWN switch, server-side only, disabled by default: only the exact string "true" turns enforcement on. While it is
 * off nothing changes (every route behaves as it did). While it is on, a gated route answers 403 unless the business's subscription is active AND the Owner-approved plan
 * includes the feature. The approved plan list is EMPTY until the Owner approves a plan-to-feature mapping, so enabling enforcement before that approval denies every gated
 * feature (fail closed, never guessed). No price appears anywhere here, and ungated capabilities (B2B participation, feedback, data export) are never routed through it.
 */
export const ENTITLEMENT_ENFORCEMENT_KEY = 'ENTITLEMENT_ENFORCEMENT_ENABLED';
export const isEntitlementEnforcementOn = (env: { ENTITLEMENT_ENFORCEMENT_ENABLED?: string | undefined }): boolean => env.ENTITLEMENT_ENFORCEMENT_ENABLED === 'true';

/**
 * Owner ruling 2026-12-05 (C4): a valid, unexpired trial receives the entitlements of the plan it is on (Starter trial -> Starter, Growth trial -> Growth). The plan
 * allocation is unchanged: a trial on a plan that is not approved (free, enterprise, unknown) is still refused by the plan lookup. Anything else fails closed: a
 * missing, invalid or past `trialEndsAt` leaves a trialing subscription as `none`. No trial duration is defined or inferred here; the stored end date is the only input.
 */
export function effectiveSubscriptionStatus(status: string | null, trialEndsAt: Date | null | undefined, now: Date): string | null {
  if (status !== 'trialing') return status;
  if (!(trialEndsAt instanceof Date) || Number.isNaN(trialEndsAt.getTime()) || Number.isNaN(now.getTime())) return status;
  return trialEndsAt.getTime() > now.getTime() ? 'active' : status;
}

/** The decision for one business and feature, from the stored subscription (pure given its inputs; the lookup is injected for tests). */
export function decideEntitlement(feature: GatedFeature, subscription: { status: string | null; planKey: string | null; trialEndsAt?: Date | null | undefined }, plans: readonly PlanEntitlements[], now: Date = new Date()): GateDecision {
  const status = effectiveSubscriptionStatus(subscription.status, subscription.trialEndsAt, now);
  return evaluateFeature(feature, { subscription: subscriptionState(status), planId: subscription.planKey }, plans);
}

export async function lookupSubscription(db: Database, businessId: string): Promise<{ status: string | null; planKey: string | null; trialEndsAt: Date | null }> {
  const [row] = await db.select({ status: businessSubscriptions.status, planKey: subscriptionPlans.key, trialEndsAt: businessSubscriptions.trialEndsAt }).from(businessSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, businessSubscriptions.planId)).where(eq(businessSubscriptions.businessId, businessId)).limit(1);
  return { status: row?.status ?? null, planKey: row?.planKey ?? null, trialEndsAt: row?.trialEndsAt ?? null };
}

/** Use after `resolveTenantContext`. A no-op unless enforcement is on; otherwise 403 `ENTITLEMENT_REQUIRED` (the response never says which plan would grant it). */
export const requireEntitlement = (feature: GatedFeature, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS) =>
  createMiddleware<{ Bindings: Bindings; Variables: TenantVariables }>(async (c, next) => {
    if (!isEntitlementEnforcementOn(c.env)) return next();
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const sub = await lookupSubscription(db as Database, c.get('businessId'));
      if (!decideEntitlement(feature, sub, plans).allowed) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
    } finally { c.executionCtx.waitUntil(close()); }
    return next();
  });
