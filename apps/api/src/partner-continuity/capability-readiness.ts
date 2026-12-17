/**
 * PCA-03: recorded legacy participation and readiness are distinct from
 * authorization. V2 terms, capability approvals and exit policy are not yet
 * available; do not translate a legacy enrollment into a V2 grant.
 */
export type LegacyEnrollment = { status: 'active' | 'suspended' | 'left'; policyVersion: string; effectiveAt: Date };
export type VerificationFact = { state: string; verifiedAt: Date | null; expiresAt: Date | null };
export function buildCapabilityReadiness(input: {
  enrollment: LegacyEnrollment | null;
  verification: VerificationFact | null;
  now: Date;
}) {
  const now = input.now.getTime();
  const v = input.verification;
  const verified = Number.isFinite(now) && v?.state === 'verified' &&
    v.verifiedAt !== null && Number.isFinite(v.verifiedAt.getTime()) && v.verifiedAt.getTime() <= now &&
    (v.expiresAt === null || (Number.isFinite(v.expiresAt.getTime()) && v.expiresAt.getTime() > now));
  const legacy = input.enrollment;
  return {
    legacyEnrollment: legacy ? { status: legacy.status, policyVersion: legacy.policyVersion, effectiveAt: legacy.effectiveAt.toISOString() } : null,
    verificationCurrent: verified,
    // A status projection is not evidence of permission to accept a particular settlement.
    settlement: { authority: 'existing_split_06_07' as const, liveEligibility: 'not_evaluated' as const },
    acquisition: {
      state: 'not_enabled' as const,
      blockers: [
        ...(!verified ? ['VERIFICATION_NOT_CURRENT'] : []),
        'V2_TERMS_NOT_AUTHORIZED',
        'CAPABILITY_APPROVAL_NOT_IMPLEMENTED',
        'OFFER_POLICY_NOT_AUTHORIZED',
      ],
    },
    continuity: {
      state: 'not_enabled' as const,
      blockers: ['EXIT_AUTHORITY_NOT_IMPLEMENTED','AFFECTED_COHORT_NOT_IMPLEMENTED','MATCHING_POLICY_NOT_AUTHORIZED'],
    },
  };
}
