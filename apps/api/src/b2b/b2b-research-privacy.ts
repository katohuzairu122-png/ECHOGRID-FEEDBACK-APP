import { AppError } from '../lib/errors';

export type B2bResearchPolicyEnv = {
  B2B_RESEARCH_MIN_GROUP_SIZE?: string | undefined;
  B2B_RESEARCH_DISCLOSURE_POLICY_VERSION?: string | undefined;
  B2B_RESEARCH_PUBLICATION_ENABLED?: string | undefined;
};

export type B2bResearchDisclosurePolicy = {
  minGroupSize: number;
  disclosurePolicyVersion: string;
};

export type B2bResearchPolicyResult =
  | { enabled: true; policy: B2bResearchDisclosurePolicy }
  | {
      enabled: false;
      reason: 'policy_not_configured' | 'policy_invalid' | 'publication_disabled';
    };

/**
 * Server-only research release gate. It has no default threshold and does not
 * accept request parameters. A release requires all three independently
 * configured values; missing, malformed, or disabled configuration fails shut.
 */
export function resolveB2bResearchDisclosurePolicy(
  env: B2bResearchPolicyEnv,
): B2bResearchPolicyResult {
  if (env.B2B_RESEARCH_PUBLICATION_ENABLED !== 'true') {
    return { enabled: false, reason: 'publication_disabled' };
  }
  const rawThreshold = env.B2B_RESEARCH_MIN_GROUP_SIZE?.trim();
  const disclosurePolicyVersion = env.B2B_RESEARCH_DISCLOSURE_POLICY_VERSION?.trim();
  if (!rawThreshold || !disclosurePolicyVersion) {
    return { enabled: false, reason: 'policy_not_configured' };
  }
  if (!/^[1-9]\d*$/.test(rawThreshold) || !/^[A-Za-z0-9._-]{1,64}$/.test(disclosurePolicyVersion)) {
    return { enabled: false, reason: 'policy_invalid' };
  }
  const minGroupSize = Number(rawThreshold);
  if (!Number.isSafeInteger(minGroupSize) || minGroupSize < 10) {
    return { enabled: false, reason: 'policy_invalid' };
  }
  return { enabled: true, policy: { minGroupSize, disclosurePolicyVersion } };
}

export type B2bResearchCohort = { key: string; businessCount: number };
export type B2bSuppressedCohort = { key: string | null; businessCount: number | null };

/**
 * Complementary suppression for a fixed, server-built partition of businesses.
 * Small cohorts are merged and their labels removed. If the suppressed bucket
 * alone is too small, the smallest visible cohort is folded in repeatedly so
 * callers cannot derive hidden values by subtraction.
 */
export function suppressB2bResearchCohorts(
  cohorts: readonly B2bResearchCohort[],
  policy: Pick<B2bResearchDisclosurePolicy, 'minGroupSize'>,
): { totalBusinessCount: number | null; cohorts: B2bSuppressedCohort[] } {
  const { minGroupSize } = policy;
  if (!Number.isSafeInteger(minGroupSize) || minGroupSize < 10) {
    throw new AppError('Research privacy policy is invalid.', 503, 'B2B_RESEARCH_POLICY_INVALID');
  }
  const keys = new Set<string>();
  for (const cohort of cohorts) {
    if (
      !cohort.key ||
      cohort.key.length > 120 ||
      keys.has(cohort.key) ||
      !Number.isSafeInteger(cohort.businessCount) ||
      cohort.businessCount < 0
    ) {
      throw new AppError('Research aggregate is invalid.', 500, 'B2B_RESEARCH_AGGREGATE_INVALID');
    }
    keys.add(cohort.key);
  }

  const total = cohorts.reduce((sum, cohort) => sum + cohort.businessCount, 0);
  if (!Number.isSafeInteger(total)) {
    throw new AppError('Research aggregate is invalid.', 500, 'B2B_RESEARCH_AGGREGATE_INVALID');
  }

  let visible = cohorts.filter((cohort) => cohort.businessCount >= minGroupSize);
  let hidden = cohorts.filter((cohort) => cohort.businessCount < minGroupSize);
  let hiddenCount = hidden.reduce((sum, cohort) => sum + cohort.businessCount, 0);
  while (hidden.length > 0 && hiddenCount < minGroupSize && visible.length > 0) {
    visible.sort(
      (left, right) =>
        left.businessCount - right.businessCount || left.key.localeCompare(right.key),
    );
    const [smallest, ...rest] = visible;
    visible = rest;
    hidden = [...hidden, smallest!];
    hiddenCount += smallest!.businessCount;
  }

  return {
    totalBusinessCount: total >= minGroupSize ? total : null,
    cohorts: [
      ...visible.map((cohort) => ({
        key: cohort.key,
        businessCount: cohort.businessCount,
      })),
      ...(hidden.length > 0
        ? [{ key: null, businessCount: hiddenCount >= minGroupSize ? hiddenCount : null }]
        : []),
    ],
  };
}
