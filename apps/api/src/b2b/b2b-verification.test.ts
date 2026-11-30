import { describe, expect, it } from 'vitest';
import { requireAuthoritativeB2bVerification } from './b2b-verification';

describe('B2B business verification boundary', () => {
  it('fails closed without an authoritative reusable verification source', () => {
    expect(() => requireAuthoritativeB2bVerification()).toThrowError(
      expect.objectContaining({
        status: 503,
        code: 'B2B_VERIFICATION_UNAVAILABLE',
      }),
    );
  });
});
