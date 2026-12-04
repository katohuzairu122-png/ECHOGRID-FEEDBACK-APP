import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { isVerified } from '../business-verification/verification-lifecycle';
import { readVerificationStatus } from '../business-verification/business-verification.service';

type Reader = Parameters<typeof readVerificationStatus>[0];

/** Postgres "undefined_table": the verification migration has not been applied to this database. */
const isMissingTable = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '42P01' || err?.cause?.code === '42P01';
};

/**
 * OD-33: the ONE authoritative eligibility check for Business Network (B2B) activity, reading the same platform-administered verification source
 * that drives the public verified badge. Fails closed: a business that is not currently `verified` (including pending, under review, restricted,
 * rejected, revoked or expired) is refused with 403, and if the verification tables are not available at all the legacy 503
 * `B2B_VERIFICATION_UNAVAILABLE` is kept, so nothing is ever inferred. Use it for NEW enrollment and partnership activity; reading one's own
 * historical records deliberately does not call it (history is preserved when verification is lost).
 */
export async function requireAuthoritativeB2bVerification(db: Reader, businessId: string, now = new Date()): Promise<void> {
  let status;
  try {
    status = await readVerificationStatus(db, businessId, now);
  } catch (e) {
    if (isMissingTable(e)) {
      throw new AppError('Business Network eligibility is unavailable until authoritative business verification is configured.', 503, 'B2B_VERIFICATION_UNAVAILABLE');
    }
    throw e;
  }
  if (!isVerified(status.state)) {
    throw new AppError('Business Network activity requires a verified business.', 403, 'B2B_VERIFICATION_REQUIRED', { state: status.state });
  }
}

export type { Database };
