import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { isExpectedB2bGate } from './network-read-gate';

describe('isExpectedB2bGate', () => {
  it('accepts the standard participation, verification and plan gates', () => {
    for (const code of ['B2B_PARTICIPATION_REQUIRED', 'B2B_VERIFICATION_REQUIRED', 'ENTITLEMENT_REQUIRED']) {
      expect(isExpectedB2bGate(new ApiError('gate', 403, code))).toBe(true);
    }
  });

  it('treats B2B_ACCESS_DENIED as a gate only where a read declares it (unread counts before participation)', () => {
    const denied = new ApiError('denied', 403, 'B2B_ACCESS_DENIED');
    expect(isExpectedB2bGate(denied)).toBe(false);
    expect(isExpectedB2bGate(denied, ['B2B_ACCESS_DENIED'])).toBe(true);
  });

  it('never hides an outage, a non-403 or an unknown code', () => {
    expect(isExpectedB2bGate(new ApiError('down', 503, 'B2B_PARTICIPATION_REQUIRED'))).toBe(false);
    expect(isExpectedB2bGate(new ApiError('other', 403, 'SOMETHING_ELSE'))).toBe(false);
    expect(isExpectedB2bGate(new ApiError('no code', 403))).toBe(false);
    expect(isExpectedB2bGate(new Error('network'))).toBe(false);
  });
});
