import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/client';
import { requireAuthoritativeB2bVerification } from './b2b-verification';
import { VERIFICATION_STATES, type VerificationState } from '../business-verification/verification-lifecycle';

/** A database whose verification lookup returns the given stored row (or none), or fails like an unmigrated database. */
export function verificationDb(state: VerificationState | null | 'missing-table', expiresAt: Date | null = null) {
  const limit = vi.fn(async () => {
    if (state === 'missing-table') throw Object.assign(new Error('relation does not exist'), { code: '42P01' });
    return state === null ? [] : [{ businessId: 'b', state, version: 1, entityType: 'registered_company', countryCode: 'GB', verifiedAt: new Date(), expiresAt, reviewDueAt: null, updatedAt: new Date() }];
  });
  const select = vi.fn(() => ({ from: () => ({ where: () => ({ limit }) }) }));
  return { select, transaction: vi.fn(), limit } as unknown as Database & { limit: typeof limit };
}

describe('B2B eligibility gate (single authoritative verification source)', () => {
  it('admits only a currently verified business', async () => {
    await expect(requireAuthoritativeB2bVerification(verificationDb('verified'), 'b')).resolves.toBeUndefined();
  });

  it.each(VERIFICATION_STATES.filter((s) => s !== 'verified'))('refuses a %s business with 403 B2B_VERIFICATION_REQUIRED', async (state) => {
    await expect(requireAuthoritativeB2bVerification(verificationDb(state), 'b')).rejects.toMatchObject({ status: 403, code: 'B2B_VERIFICATION_REQUIRED' });
  });

  it('refuses a business with no verification record at all', async () => {
    await expect(requireAuthoritativeB2bVerification(verificationDb(null), 'b')).rejects.toMatchObject({ status: 403, code: 'B2B_VERIFICATION_REQUIRED' });
  });

  it('treats a verification past its expiry as not verified', async () => {
    const now = new Date('2026-12-04T00:00:00Z');
    await expect(requireAuthoritativeB2bVerification(verificationDb('verified', new Date('2026-12-03T00:00:00Z')), 'b', now)).rejects.toMatchObject({ code: 'B2B_VERIFICATION_REQUIRED' });
    await expect(requireAuthoritativeB2bVerification(verificationDb('verified', new Date('2026-12-05T00:00:00Z')), 'b', now)).resolves.toBeUndefined();
  });

  it('keeps the legacy 503 B2B_VERIFICATION_UNAVAILABLE when the verification tables do not exist (nothing is inferred)', async () => {
    await expect(requireAuthoritativeB2bVerification(verificationDb('missing-table'), 'b')).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
  });

  it('does not swallow unrelated database failures as an eligibility answer', async () => {
    const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => { throw new Error('connection lost'); } }) }) }) } as unknown as Database;
    await expect(requireAuthoritativeB2bVerification(db, 'b')).rejects.toThrow('connection lost');
  });
});
