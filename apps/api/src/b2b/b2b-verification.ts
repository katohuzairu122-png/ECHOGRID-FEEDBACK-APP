import { AppError } from '../lib/errors';

/**
 * Split 09 must reuse the platform's authoritative business-verification contract.
 * No such completed source is available in this codebase, so every eligibility
 * boundary fails closed until an adapter can read that source without inference.
 */
export function requireAuthoritativeB2bVerification(): void {
  throw new AppError(
    'Business Network eligibility is unavailable until authoritative business verification is configured.',
    503,
    'B2B_VERIFICATION_UNAVAILABLE',
  );
}
