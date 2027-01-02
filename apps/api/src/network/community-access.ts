import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businessSubscriptions, subscriptionPlans } from '../db/schema';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import type { PlanEntitlements } from '../entitlements/entitlement-gate';
import { allowsFeatureSubscription } from '../b2b/b2b-commercial-entitlement';

/**
 * TSL-COMMUNITY-ACCESS-R01: automatic, server-side Community eligibility. An ACTIVE business with an eligible paid subscription qualifies; there is no
 * application, enrolment, B2B participation, B2B terms or B2B verification involved, and nothing here is read from the browser. The subscription is read
 * fresh each time, so expiry, cancellation, downgrade and restoration take effect on the next request. Historical posts are never touched here.
 */
export type CommunityAccess = {
  /** May prepare and publish new posts now. */
  canPublish: boolean;
  /** `paid_plan` when the only thing missing is the subscription; `business_inactive` when suspended or closed. */
  missing: Array<'business_active' | 'paid_plan'>;
};

export function decideCommunityAccess(input: { businessActive: boolean; subscription: { status: string | null; planKey: string | null; trialEndsAt: Date | null; currentPeriodEnd: Date | null }; now: Date; plans?: readonly PlanEntitlements[] }): CommunityAccess {
  const entitled = allowsFeatureSubscription('community_publishing', input.subscription, input.now, input.plans ?? APPROVED_PLAN_ENTITLEMENTS);
  const missing: CommunityAccess['missing'] = [];
  if (!input.businessActive) missing.push('business_active');
  if (!entitled) missing.push('paid_plan');
  return { canPublish: missing.length === 0, missing };
}

export async function readCommunityEntitlement(db: Pick<Database, 'select'>, businessId: string, now: Date = new Date(), plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS): Promise<boolean> {
  const [row] = await db.select({
    status: businessSubscriptions.status, planKey: subscriptionPlans.key, trialEndsAt: businessSubscriptions.trialEndsAt, currentPeriodEnd: businessSubscriptions.currentPeriodEnd,
  }).from(businessSubscriptions).innerJoin(subscriptionPlans, eq(subscriptionPlans.id, businessSubscriptions.planId)).where(eq(businessSubscriptions.businessId, businessId)).limit(1);
  if (!row) return false;
  return allowsFeatureSubscription('community_publishing', row, now, plans);
}
