import type { PlanEntitlements } from '../entitlements/entitlement-gate';

/**
 * The plan entitlements approved for communications. EMPTY on purpose: the Owner has not approved a plan-to-channel mapping or any messages_per_month limit, and
 * this code does not invent one. While this list is empty every campaign delivery is refused (`unknown_plan`), which is the required fail-closed behaviour.
 * Approving plans means adding entries here (reusing the approved subscription definitions) and releasing that change; no price appears in this structure.
 */
export const APPROVED_PLAN_ENTITLEMENTS: readonly PlanEntitlements[] = [];
