/**
 * CCP-16 — plan entitlement gate (pure, deterministic; no I/O, clock or pricing).
 *
 * Decides whether a business may use a gated capability. It carries NO prices
 * and never changes approved subscription pricing: a plan here is only a set
 * of feature grants and numeric limits supplied by the caller.
 *
 * Rules enforced:
 *  - fail closed: unknown feature, unknown plan, or inactive subscription => denied;
 *  - B2B participation (and other UNGATED_FEATURES) is never subscription-gated;
 *  - limits are non-negative safe integers; usage at or above the limit is denied;
 *  - reasons are returned in a fixed order for stable audit output.
 */

export const GATED_FEATURES = [
  'loyalty_programmes',
  'card_design',
  'marketing_email',
  'marketing_sms',
  'marketing_whatsapp',
  'automation_workflows',
  'segments_rfm',
  'integrations_centre',
  'analytics_advanced',
  'sandbox',
  /** ENT-B2B-01: full B2B commercial access (detailed profiles and catalogues, contact cards, commercial inquiries, private inbox). Growth or higher. B2B discoverability and basic search stay free (UNGATED `b2b_participation`). */
  'b2b_commercial',
  /** TSL-COMMUNITY-ACCESS-R01: self-service Community publishing. Every approved paid plan (Starter, Growth, Business). Free and unlisted (contractual) plans are not granted. */
  'community_publishing',
] as const;
export type GatedFeature = (typeof GATED_FEATURES)[number];

/** Capabilities that must work regardless of subscription state. */
export const UNGATED_FEATURES = ['b2b_participation', 'customer_feedback', 'data_export'] as const;
export type UngatedFeature = (typeof UNGATED_FEATURES)[number];

export const LIMIT_KEYS = ['branches', 'cashiers', 'messages_per_month', 'automations_active'] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export type SubscriptionState = 'active' | 'grace' | 'past_due' | 'cancelled' | 'none';

export interface PlanEntitlements {
  readonly planId: string;
  readonly features: readonly GatedFeature[];
  readonly limits: Partial<Record<LimitKey, number>>;
}

export interface BusinessEntitlementContext {
  readonly subscription: SubscriptionState;
  readonly planId: string | null;
}

export type DenyReason =
  | 'unknown_feature'
  | 'subscription_inactive'
  | 'unknown_plan'
  | 'feature_not_in_plan'
  | 'limit_reached'
  | 'invalid_configuration';

export interface GateDecision {
  readonly allowed: boolean;
  readonly reasons: readonly DenyReason[];
}

const ACTIVE_STATES: ReadonlySet<SubscriptionState> = new Set(['active', 'grace']);

const isUngated = (f: string): f is UngatedFeature => (UNGATED_FEATURES as readonly string[]).includes(f);
const isGated = (f: string): f is GatedFeature => (GATED_FEATURES as readonly string[]).includes(f);
const validLimit = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function validatePlans(plans: readonly PlanEntitlements[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const p of plans) {
    if (!p.planId) errors.push('plan has no id');
    if (seen.has(p.planId)) errors.push(`duplicate plan ${p.planId}`);
    seen.add(p.planId);
    for (const f of p.features) if (!isGated(f)) errors.push(`${p.planId}: unknown feature ${String(f)}`);
    for (const [k, v] of Object.entries(p.limits)) {
      if (!(LIMIT_KEYS as readonly string[]).includes(k)) errors.push(`${p.planId}: unknown limit ${k}`);
      else if (!validLimit(v)) errors.push(`${p.planId}: limit ${k} must be a non-negative integer`);
    }
  }
  return errors;
}

/** Can the business use `feature`? Optional `usage` (current count) is checked against `limit`. */
export function evaluateFeature(
  feature: string,
  business: BusinessEntitlementContext,
  plans: readonly PlanEntitlements[],
  limit?: { key: LimitKey; usage: number },
): GateDecision {
  if (isUngated(feature)) return { allowed: true, reasons: [] };
  if (!isGated(feature)) return { allowed: false, reasons: ['unknown_feature'] };
  if (validatePlans(plans).length > 0) return { allowed: false, reasons: ['invalid_configuration'] };

  const reasons: DenyReason[] = [];
  if (!ACTIVE_STATES.has(business.subscription)) reasons.push('subscription_inactive');

  const plan = business.planId ? plans.find((p) => p.planId === business.planId) : undefined;
  if (!plan) {
    reasons.push('unknown_plan');
  } else {
    if (!plan.features.includes(feature)) reasons.push('feature_not_in_plan');
    if (limit) {
      const cap = plan.limits[limit.key];
      if (!Number.isSafeInteger(limit.usage) || limit.usage < 0) reasons.push('invalid_configuration');
      else if (cap === undefined || limit.usage >= cap) reasons.push('limit_reached');
    }
  }
  return { allowed: reasons.length === 0, reasons };
}
