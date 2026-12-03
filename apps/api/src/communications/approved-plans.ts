import type { GatedFeature, PlanEntitlements } from '../entitlements/entitlement-gate';

/**
 * CCP-OD-01 (Owner ruling 2026-12-03): the Starter/Growth capability allocation is the DEVELOPMENT BASELINE for plan entitlements.
 *
 * - Capabilities only. NO numeric limit is approved: message allowances (`messages_per_month`) and feature limits stay unapproved until cost analysis and explicit
 *   Owner approval, so every limit-checked path (campaign delivery) still fails closed (`volume_exhausted` / `limit_reached`) because no limit is stated.
 * - Plans not listed here (free, business, enterprise, unknown keys) are NOT approved and are refused (`unknown_plan`) once enforcement is on; that is a deliberate
 *   fail-closed default, not a decision about those plans. Enforcement itself (`ENTITLEMENT_ENFORCEMENT_ENABLED`) stays off until the Owner activates it.
 * - No price, credit or subscription definition is read or changed here; plan ids are the existing catalogue keys (`billing/subscription-catalog.ts`).
 * - `sandbox` is an internal capability and is granted to no plan. Ungated capabilities (B2B participation, feedback, data export) are never plan-gated.
 *
 * The exact allocation below is a derivation from the existing gated-feature catalogue; the Owner's referenced proposal table was not available in the repository.
 * Changing it means editing this list and releasing the change (the tests pin it).
 */
const STARTER_FEATURES: readonly GatedFeature[] = ['loyalty_programmes', 'card_design', 'marketing_email', 'segments_rfm'];
const GROWTH_FEATURES: readonly GatedFeature[] = [...STARTER_FEATURES, 'marketing_sms', 'marketing_whatsapp', 'automation_workflows', 'integrations_centre', 'analytics_advanced'];

export const APPROVED_PLAN_ENTITLEMENTS: readonly PlanEntitlements[] = Object.freeze([
  Object.freeze({ planId: 'starter', features: Object.freeze([...STARTER_FEATURES]), limits: Object.freeze({}) }),
  Object.freeze({ planId: 'growth', features: Object.freeze([...GROWTH_FEATURES]), limits: Object.freeze({}) }),
]);
