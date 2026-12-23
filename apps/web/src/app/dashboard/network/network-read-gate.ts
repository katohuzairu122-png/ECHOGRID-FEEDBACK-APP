import { ApiError } from '@/lib/api-error';

/**
 * Restriction codes the Business Network API answers with a stable 403 before a business may read a section. They are the
 * restriction working, not a data outage, so the page shows the restriction instead of "temporarily unavailable".
 */
export const EXPECTED_B2B_GATES: ReadonlySet<string> = new Set([
  'B2B_PARTICIPATION_REQUIRED',
  'B2B_VERIFICATION_REQUIRED',
  'ENTITLEMENT_REQUIRED',
]);

/**
 * True when `error` is one of the expected gates, or one of `extraGates` that a single read declares for itself.
 * `/b2b/unread` answers B2B_ACCESS_DENIED for an entitled business that has no active participation yet; elsewhere that code
 * can mean a real refusal, so it is only accepted where a read names it.
 */
export function isExpectedB2bGate(error: unknown, extraGates: readonly string[] = []): error is ApiError & { code: string } {
  return (
    error instanceof ApiError &&
    error.status === 403 &&
    typeof error.code === 'string' &&
    (EXPECTED_B2B_GATES.has(error.code) || extraGates.includes(error.code))
  );
}
