import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { decideEntitlement, effectiveSubscriptionStatus } from './entitlement-enforcement';
import { capacityLevel, capacityThresholds, enforcedCapacity, type CapacityLevel } from './customer-capacity';
import { GATED_FEATURES, type GatedFeature, type PlanEntitlements } from './entitlement-gate';

/**
 * ENT-UX-01 / CAP-UX-01: the read model behind locked-feature presentation and the customer-capacity indicator. PRESENTATION ONLY: every route still enforces
 * the gate on the server. This view carries no restricted business data, no price and no payment detail: only which capabilities the current plan includes,
 * the lowest approved plan that does, and customer-count figures for the caller's own business.
 *
 * Feature states are mutually exclusive and ordered by precedence:
 *   unavailable          no approved plan includes it (for example the internal sandbox): never presented as purchasable.
 *   control_inactive     its platform control is off, so it cannot be used on any plan: never presented as purchasable.
 *   provider_missing     the provider it needs is not configured: never presented as purchasable. (Reserved: populated only from `missingProviders`.)
 *   locked_subscription  the current plan or subscription does not include it: the ONLY purchasable state; `minimumPlan` names the lowest approved plan.
 *   available            the current subscription includes it.
 * A missing USER permission is a different axis (role-based navigation) and is deliberately not decided here.
 */
export type FeatureState = 'available' | 'locked_subscription' | 'unavailable' | 'control_inactive' | 'provider_missing';
export type SubscriptionView = 'active' | 'trial' | 'past_due' | 'cancelled' | 'none';

export interface FeatureView { readonly feature: GatedFeature; readonly state: FeatureState; readonly minimumPlan: string | null }
export interface CapacityView {
  readonly count: number;
  /** The ENFORCED limit for the current plan, or null when this plan has no enforced limit (never "unlimited"). */
  readonly limit: number | null;
  readonly remaining: number | null;
  readonly percentConsumed: number | null;
  readonly level: CapacityLevel | null;
  readonly thresholds: { readonly warning: number; readonly upgrade: number; readonly prominent: number; readonly reached: number } | null;
  /** Whether the server currently refuses enrolment past the limit (the independent control). The indicator is informative either way. */
  readonly enforced: boolean;
  /** The lowest approved plan above the current one that is NOT capped at the current limit, or null. */
  readonly upgradeTo: string | null;
}
export interface EntitlementViewDto { readonly planKey: string | null; readonly subscription: SubscriptionView; readonly features: readonly FeatureView[]; readonly capacity: CapacityView }

export interface EntitlementViewInput {
  readonly status: string | null;
  readonly planKey: string | null;
  readonly trialEndsAt?: Date | null | undefined;
  readonly now: Date;
  readonly customerCount: number;
  readonly capacityEnforced: boolean;
  readonly plans?: readonly PlanEntitlements[];
  readonly inactiveControls?: ReadonlySet<GatedFeature>;
  readonly missingProviders?: ReadonlySet<GatedFeature>;
}

/** Plans in upgrade order. Only approved plans appear: an unapproved plan is never offered as a destination. */
const PLAN_ORDER = ['starter', 'growth', 'business'] as const;

export function minimumPlanFor(feature: GatedFeature, plans: readonly PlanEntitlements[]): string | null {
  for (const key of PLAN_ORDER) if (plans.find((p) => p.planId === key)?.features.includes(feature)) return key;
  const any = plans.find((p) => p.features.includes(feature));
  return any ? any.planId : null;
}

export function subscriptionView(status: string | null, trialEndsAt: Date | null | undefined, now: Date): SubscriptionView {
  const effective = effectiveSubscriptionStatus(status, trialEndsAt, now);
  if (status === 'trialing' && effective === 'active') return 'trial';
  if (effective === 'active') return 'active';
  if (effective === 'past_due') return 'past_due';
  if (effective === 'canceled') return 'cancelled';
  return 'none';
}

export function buildEntitlementView(input: EntitlementViewInput): EntitlementViewDto {
  const plans = input.plans ?? APPROVED_PLAN_ENTITLEMENTS;
  const features: FeatureView[] = GATED_FEATURES.map((feature) => {
    const minimumPlan = minimumPlanFor(feature, plans);
    if (minimumPlan === null) return { feature, state: 'unavailable', minimumPlan: null };
    if (input.inactiveControls?.has(feature)) return { feature, state: 'control_inactive', minimumPlan: null };
    if (input.missingProviders?.has(feature)) return { feature, state: 'provider_missing', minimumPlan: null };
    const allowed = decideEntitlement(feature, { status: input.status, planKey: input.planKey, trialEndsAt: input.trialEndsAt }, plans, input.now).allowed;
    return allowed ? { feature, state: 'available', minimumPlan } : { feature, state: 'locked_subscription', minimumPlan };
  });
  const limit = enforcedCapacity(input.planKey);
  const capacity: CapacityView = limit === null
    ? { count: input.customerCount, limit: null, remaining: null, percentConsumed: null, level: null, thresholds: null, enforced: input.capacityEnforced, upgradeTo: null }
    : {
        count: input.customerCount, limit,
        remaining: Math.max(0, limit - input.customerCount),
        percentConsumed: Math.min(100, Math.floor((input.customerCount * 100) / limit)),
        level: capacityLevel(input.customerCount, limit),
        thresholds: capacityThresholds(limit),
        enforced: input.capacityEnforced,
        upgradeTo: 'growth',
      };
  return { planKey: input.planKey, subscription: subscriptionView(input.status, input.trialEndsAt, input.now), features, capacity };
}

/**
 * The platform control that must be on before a gated capability can be used at all. Only controls that exist today are listed (verified against the
 * environment type); a capability with no entry has no separate control. A control that is not exactly "true" is inactive, so the capability is reported as
 * `control_inactive` and never offered for purchase.
 */
export const FEATURE_CONTROL_KEYS: Readonly<Partial<Record<GatedFeature, string>>> = Object.freeze({
  card_design: 'CARD_DESIGNS_ENABLED',
  marketing_email: 'COMMUNICATIONS_ENABLED',
  marketing_sms: 'COMMUNICATIONS_ENABLED',
  marketing_whatsapp: 'COMMUNICATIONS_ENABLED',
  automation_workflows: 'AUTOMATION_ENABLED',
  segments_rfm: 'CUSTOMER_INTELLIGENCE_ENABLED',
  integrations_centre: 'INTEGRATIONS_ENABLED',
  analytics_advanced: 'LOYALTY_ANALYTICS_ENABLED',
});

export function inactiveControlsFromEnv(env: Readonly<Record<string, unknown>>): Set<GatedFeature> {
  const out = new Set<GatedFeature>();
  for (const [feature, key] of Object.entries(FEATURE_CONTROL_KEYS) as [GatedFeature, string][]) if (env[key] !== 'true') out.add(feature);
  return out;
}
