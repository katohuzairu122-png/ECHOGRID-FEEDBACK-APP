import type { AttemptResult } from './sign-in-attempts';

/**
 * Kept out of the 'use server' action file: a server-action module may export only async functions, so this pure helper (and
 * the error-code type) live here.
 */
export type UnifiedSignInErrorCode = 'invalid_credentials' | 'rate_limited' | 'unavailable';

/** Only when nobody authenticated: rate limiting wins, then unavailability, else the one generic failure (no enumeration). */
export function combineAttempts(results: readonly AttemptResult[]): UnifiedSignInErrorCode {
  if (results.includes('rate_limited')) return 'rate_limited';
  if (results.includes('unavailable')) return 'unavailable';
  return 'invalid_credentials';
}
