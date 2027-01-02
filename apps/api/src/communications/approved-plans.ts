import type { GatedFeature, PlanEntitlements } from '../entitlements/entitlement-gate';

/**
 * CCP-OD-01 (Owner ruling 2026-12-03): the Starter/Growth capability allocation is the DEVELOPMENT BASELINE for plan entitlements.
 *
 * - Capabilities only. NO numeric limit is approved: message allowances (`messages_per_month`) and feature limits stay unapproved until cost analysis and explicit
 *   Owner approval, so every limit-checked path (campaign delivery) still fails closed (`volume_exhausted` / `limit_reached`) because no limit is stated.
 * - Plans not listed here (free, business, enterprise, unknown keys) are NOT approved and are refused (`unknown_plan`) once enforcement is on; that is a deliberate
 *   fail-closed default, not a decision about those plans. Enforcement itself (`ENTITLEMENT_ENFORCEMENT_ENABLED`) stays off until the Owner activates it.
 * - No price, credit or subscription definition is read or changed here; plan ids are the existing catalogue keys (`billing/subscription-catalog.ts`).
 * - (Superseded by the 2026-12-05 directive for Business: the sandbox is granted to Business only.) Ungated capabilities (B2B participation, feedback, data export) are never plan-gated.
 *
 * The exact allocation below is a derivation from the existing gated-feature catalogue; the Owner's referenced proposal table was not available in the repository.
 * Changing it means editing this list and releasing the change (the tests pin it).
 */
/**
 * OWNER MASTER DIRECTIVE 2026-12-05 (D2-D4) supersedes the CCP-OD-01 derivation above for the plans it names:
 *  - Starter: core loyalty programmes and the card designer (cashier operations, branded QR and basic customer analytics are not separately gated).
 *  - Growth: Starter plus marketing communications (email, SMS, WhatsApp), marketing automation, customer segmentation, advanced analytics and full B2B commercial access.
 *  - Business: Growth plus advanced integrations and the sandbox.
 *  - Enterprise is CONTRACTUAL: it is not listed here, so it is refused until contract-specific entitlements are supplied. Free has no gated capability.
 * Still capabilities only: no numeric limit is approved here (customer capacity is its own policy in `entitlements/customer-capacity.ts`).
 */
const STARTER_FEATURES: readonly GatedFeature[] = ['loyalty_programmes', 'card_design', 'community_publishing'];
const GROWTH_FEATURES: readonly GatedFeature[] = [...STARTER_FEATURES, 'marketing_email', 'marketing_sms', 'marketing_whatsapp', 'automation_workflows', 'segments_rfm', 'analytics_advanced', 'b2b_commercial'];
const BUSINESS_FEATURES: readonly GatedFeature[] = [...GROWTH_FEATURES, 'integrations_centre', 'sandbox'];

export const APPROVED_PLAN_ENTITLEMENTS: readonly PlanEntitlements[] = Object.freeze([
  Object.freeze({ planId: 'starter', features: Object.freeze([...STARTER_FEATURES]), limits: Object.freeze({}) }),
  Object.freeze({ planId: 'growth', features: Object.freeze([...GROWTH_FEATURES]), limits: Object.freeze({}) }),
  Object.freeze({ planId: 'business', features: Object.freeze([...BUSINESS_FEATURES]), limits: Object.freeze({}) }),
]);
