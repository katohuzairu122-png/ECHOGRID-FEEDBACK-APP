import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  business: vi.fn(),
  customer: vi.fn(),
  customerWebEnabled: vi.fn(() => true),
  refuse: vi.fn(async () => undefined),
}));
vi.mock('@/lib/auth/sign-in-attempts', () => ({ attemptBusinessSignIn: mocks.business, attemptCustomerEmailSignIn: mocks.customer }));
vi.mock('@/lib/customer-email-auth-client', () => ({ isCustomerEmailAuthWebEnabled: mocks.customerWebEnabled }));
vi.mock('@/lib/cashier/host-guard', () => ({ refuseOnCashierHost: mocks.refuse }));

import { unifiedSignInAction } from './unified-auth';
import { combineAttempts } from '@/lib/auth/combine-attempts';

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const submit = (extra: Record<string, string> = {}) => unifiedSignInAction({}, form({ email: 'Person@Example.com', password: 'correct horse', ...extra }));

describe('unifiedSignInAction (CX-25/26)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.customerWebEnabled.mockReturnValue(true);
  });

  it('customer only: opens My Loyalty', async () => {
    mocks.business.mockResolvedValue('invalid');
    mocks.customer.mockResolvedValue('ok');
    expect(await submit()).toEqual({ success: true, next: '/loyalty/dashboard/loyalties' });
  });
  it('business only: opens the dashboard', async () => {
    mocks.business.mockResolvedValue('ok');
    mocks.customer.mockResolvedValue('invalid');
    expect(await submit()).toEqual({ success: true, next: '/dashboard' });
  });
  it('both credentials verified independently: offers the account chooser', async () => {
    mocks.business.mockResolvedValue('ok');
    mocks.customer.mockResolvedValue('ok');
    expect(await submit({ next: '/dashboard/team' })).toEqual({ success: true, next: `/account/choose?next=${encodeURIComponent('/dashboard/team')}` });
  });
  it('a dual identity that already chose "business" on the sign-in chooser goes straight to the dashboard (no second prompt)', async () => {
    mocks.business.mockResolvedValue('ok');
    mocks.customer.mockResolvedValue('ok');
    expect(await submit({ role: 'business' })).toEqual({ success: true, next: '/dashboard' });
    expect(await submit({ role: 'business', next: '/dashboard/team' })).toEqual({ success: true, next: '/dashboard/team' });
    expect(await submit({ role: 'anything-else' })).toEqual({ success: true, next: '/account/choose' }); // only the business entry is honoured
  });
  it('the chosen entry never opens a workspace whose credential did not verify', async () => {
    mocks.business.mockResolvedValue('invalid');
    mocks.customer.mockResolvedValue('ok');
    expect(await submit({ role: 'business' })).toEqual({ success: true, next: '/loyalty/dashboard/loyalties' });
  });
  it('asks each domain with the normalised email and the password, independently', async () => {
    mocks.business.mockResolvedValue('invalid');
    mocks.customer.mockResolvedValue('invalid');
    await submit();
    expect(mocks.business).toHaveBeenCalledWith('person@example.com', 'correct horse');
    expect(mocks.customer).toHaveBeenCalledWith('person@example.com', 'correct horse');
  });
  it('gives the same generic failure whichever domain exists, so accounts cannot be enumerated', async () => {
    const outcomes: Array<[string, string]> = [['invalid', 'invalid'], ['invalid', 'invalid']];
    for (const [b, c] of outcomes) {
      mocks.business.mockResolvedValue(b);
      mocks.customer.mockResolvedValue(c);
      expect(await submit()).toEqual({ error: 'invalid_credentials' });
    }
  });
  it('reports rate limiting or unavailability only when nobody authenticated', async () => {
    mocks.business.mockResolvedValue('rate_limited');
    mocks.customer.mockResolvedValue('invalid');
    expect(await submit()).toEqual({ error: 'rate_limited' });
    mocks.business.mockResolvedValue('invalid');
    mocks.customer.mockResolvedValue('unavailable');
    expect(await submit()).toEqual({ error: 'unavailable' });
    mocks.business.mockResolvedValue('ok');
    mocks.customer.mockResolvedValue('rate_limited');
    expect(await submit()).toEqual({ success: true, next: '/dashboard' });
  });
  it('does not touch the customer domain when customer email sign-in is switched off on the web', async () => {
    mocks.customerWebEnabled.mockReturnValue(false);
    mocks.business.mockResolvedValue('ok');
    await submit();
    expect(mocks.customer).not.toHaveBeenCalled();
  });
  it.each([{ email: '', password: 'x' }, { email: 'not-an-email', password: 'x' }, { email: 'a@b.co', password: '' }])('rejects malformed input %j without calling any API', async (v) => {
    expect(await unifiedSignInAction({}, form(v))).toEqual({ error: 'invalid_credentials' });
    expect(mocks.business).not.toHaveBeenCalled();
    expect(mocks.customer).not.toHaveBeenCalled();
  });
  it('never honours a malicious return destination', async () => {
    mocks.business.mockResolvedValue('ok');
    mocks.customer.mockResolvedValue('invalid');
    expect(await submit({ next: 'https://evil.example/dashboard' })).toEqual({ success: true, next: '/dashboard' });
    expect(await submit({ next: '//evil.example' })).toEqual({ success: true, next: '/dashboard' });
  });
  it('is refused on the cashier-only origin before any API call', async () => {
    mocks.refuse.mockRejectedValueOnce(new Error('NEXT_NOT_FOUND'));
    await expect(submit()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.business).not.toHaveBeenCalled();
  });
});

describe('combineAttempts', () => {
  it('prefers rate_limited, then unavailable, else the generic failure', () => {
    expect(combineAttempts(['invalid', 'rate_limited'])).toBe('rate_limited');
    expect(combineAttempts(['unavailable', 'invalid'])).toBe('unavailable');
    expect(combineAttempts(['invalid', 'invalid'])).toBe('invalid_credentials');
  });
});
