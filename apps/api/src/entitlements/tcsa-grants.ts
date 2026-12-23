import type { CommercialCapability, CommercialGrant } from './tcsa-commercial';

/**
 * TCSA-09A: the OWNER-APPROVED monthly capability allowances (Owner directive TCSA-09, development operation). A capability with an allowance of 0 is
 * simply absent from the plan (`feature_not_in_plan`). `usage_expansion` is an ELIGIBILITY flag (limit 1, never metered): no expansion price, pack or
 * quantity exists, so the capability only marks plans that may be offered expansion later (`usageExpansionEligible`). ENTERPRISE has NO entry on purpose:
 * its allowances are individually contracted and "contractual" is never read as unlimited; with no grant every capability is refused (`unapproved_grant`).
 * Allowances are enforced atomically per billing period by `consumeUsage` (subscription row lock, idempotency key); nothing here prices anything.
 * Production activation stays behind `TCSA_COMMERCIAL_ENABLED` and a separate release authorization.
 */
const grant = (planId: string, limits: Partial<Record<CommercialCapability, number>>): CommercialGrant => {
  const positive = Object.entries(limits).filter(([, n]) => (n ?? 0) > 0) as [CommercialCapability, number][];
  return Object.freeze({ planId, capabilities: Object.freeze(positive.map(([c]) => c)), limits: Object.freeze(Object.fromEntries(positive)) });
};

export const APPROVED_COMMERCIAL_GRANTS: readonly CommercialGrant[] = Object.freeze([
  grant('starter', { survey_publish: 3, campaign_publish: 2 }),
  grant('growth', { survey_publish: 15, campaign_publish: 10, campaign_trial: 5, referral_ticket: 5, product_promotion: 10, combined_campaign: 5, usage_expansion: 1 }),
  grant('business', { survey_publish: 50, campaign_publish: 30, campaign_trial: 20, referral_ticket: 20, product_promotion: 30, combined_campaign: 20, usage_expansion: 1 }),
]);

/** Plans the Owner approved for usage expansion (eligibility only; no price or quantity is defined). */
export const usageExpansionEligible = (planId: string | null | undefined): boolean =>
  APPROVED_COMMERCIAL_GRANTS.some((g) => g.planId === planId && g.capabilities.includes('usage_expansion'));
