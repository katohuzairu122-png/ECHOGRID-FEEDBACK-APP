/**
 * PCA-08 — explicit implementation boundaries for the current candidate.
 * This is NOT a release authorization service, a live readiness endpoint,
 * or proof of hosted test execution. No caller can supply a boolean override.
 * Update only after the corresponding implementation and evidence exist.
 */
export const CONTINUITY_ACCEPTANCE_BOUNDARIES = [
  'VERIFIED_EXIT_AND_COHORT_NOT_ACCEPTED',
  'CAPABILITY_TERMS_AND_APPROVAL_NOT_ACCEPTED',
  'OFFER_PUBLICATION_RESERVATION_FULFILLMENT_NOT_ACCEPTED',
  'CUSTOMER_CONSENT_MATCHING_JOIN_NOT_ACCEPTED',
  'DURABLE_ATTRIBUTION_AND_REVERSAL_NOT_ACCEPTED',
  'ECONOMIC_POLICY_NOT_APPROVED',
  'INTEGRATED_DATABASE_BROWSER_ACCEPTANCE_NOT_ESTABLISHED',
  'PILOT_AND_RELEASE_NOT_AUTHORIZED',
] as const;

export function currentContinuityAcceptanceBoundary() {
  return {
    operationalAcceptance: 'not_established' as const,
    customerRedistribution: 'not_authorized' as const,
    acquisitionCredits: 'not_authorized' as const,
    blockers: [...CONTINUITY_ACCEPTANCE_BOUNDARIES],
  };
}
