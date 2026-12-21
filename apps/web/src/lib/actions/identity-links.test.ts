import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class FakeApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
    ) {
      super(message);
    }
  }
  return {
    apiFetch: vi.fn(),
    customerApiFetch: vi.fn(),
    business: vi.fn(),
    customer: vi.fn(),
    FakeApiError,
  };
});
vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch, ApiError: mocks.FakeApiError }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: mocks.customerApiFetch }));
vi.mock('@/lib/auth/sign-in-attempts', () => ({
  attemptBusinessSignIn: mocks.business,
  attemptCustomerEmailSignIn: mocks.customer,
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  linkBusinessAccountAction,
  linkCustomerAccountAction,
  switchAccountAction,
  unlinkFromBusinessAction,
  unlinkFromCustomerAction,
} from './identity-links';

const form = (v: Record<string, string>) => {
  const f = new FormData();
  Object.entries(v).forEach(([k, x]) => f.set(k, x));
  return f;
};

describe('identity link actions (CX-27/30)', () => {
  beforeEach(() => {
    [mocks.apiFetch, mocks.customerApiFetch, mocks.business, mocks.customer].forEach((m) =>
      m.mockReset(),
    );
  });

  it('links from the customer side by sending the re-entered business email and password to the customer endpoint', async () => {
    mocks.customerApiFetch.mockResolvedValue({ linked: true });
    expect(
      await linkBusinessAccountAction({}, form({ email: 'biz@example.com', password: 'pw' })),
    ).toEqual({ done: true });
    expect(mocks.customerApiFetch).toHaveBeenCalledWith('/customer-identity-links', {
      method: 'POST',
      body: JSON.stringify({ businessEmail: 'biz@example.com', businessPassword: 'pw' }),
    });
  });

  it('links from the business side by sending the re-entered customer email and password to the staff endpoint', async () => {
    mocks.apiFetch.mockResolvedValue({ linked: true });
    expect(
      await linkCustomerAccountAction({}, form({ email: 'c@example.com', password: 'pw' })),
    ).toEqual({ done: true });
    expect(mocks.apiFetch).toHaveBeenCalledWith('/identity-links', {
      method: 'POST',
      body: JSON.stringify({ customerEmail: 'c@example.com', customerPassword: 'pw' }),
    });
  });

  it('maps API failures to friendly codes without exposing the API message', async () => {
    mocks.customerApiFetch.mockRejectedValueOnce(
      new mocks.FakeApiError('raw secret detail', 400, 'IDENTITY_LINK_INVALID'),
    );
    expect(await linkBusinessAccountAction({}, form({ email: 'a@b.co', password: 'x' }))).toEqual({
      error: 'invalid',
    });
    mocks.customerApiFetch.mockRejectedValueOnce(new mocks.FakeApiError('x', 409));
    expect(await linkBusinessAccountAction({}, form({ email: 'a@b.co', password: 'x' }))).toEqual({
      error: 'conflict',
    });
    mocks.customerApiFetch.mockRejectedValueOnce(new mocks.FakeApiError('x', 429));
    expect(await linkBusinessAccountAction({}, form({ email: 'a@b.co', password: 'x' }))).toEqual({
      error: 'rate_limited',
    });
    mocks.customerApiFetch.mockRejectedValueOnce(new Error('network'));
    expect(await linkBusinessAccountAction({}, form({ email: 'a@b.co', password: 'x' }))).toEqual({
      error: 'unavailable',
    });
  });

  it('unlinks with the signed-in account own password', async () => {
    mocks.customerApiFetch.mockResolvedValue({});
    mocks.apiFetch.mockResolvedValue({});
    expect(await unlinkFromCustomerAction({}, form({ password: 'mine' }))).toEqual({ done: true });
    expect(await unlinkFromBusinessAction({}, form({ password: 'mine' }))).toEqual({ done: true });
    expect(mocks.customerApiFetch).toHaveBeenCalledWith('/customer-identity-links/unlink', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: 'mine' }),
    });
    expect(mocks.apiFetch).toHaveBeenCalledWith('/identity-links/unlink', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: 'mine' }),
    });
  });

  describe('switchAccountAction', () => {
    it('switches customer to business by signing in to the LINKED email from the server record with the entered password', async () => {
      mocks.customerApiFetch.mockResolvedValue({
        linked: true,
        otherLoginEmail: 'biz@example.com',
      });
      mocks.business.mockResolvedValue('ok');
      expect(
        await switchAccountAction(
          {},
          form({ target: 'business', password: 'pw', email: 'attacker@example.com' }),
        ),
      ).toEqual({ done: true, next: '/dashboard' });
      expect(mocks.business).toHaveBeenCalledWith('biz@example.com', 'pw');
    });

    it('switches business to customer, opening My Loyalty', async () => {
      mocks.apiFetch.mockResolvedValue({ linked: true, otherLoginEmail: 'c@example.com' });
      mocks.customer.mockResolvedValue('ok');
      expect(await switchAccountAction({}, form({ target: 'customer', password: 'pw' }))).toEqual({
        done: true,
        next: '/loyalty/dashboard/loyalties',
      });
      expect(mocks.customer).toHaveBeenCalledWith('c@example.com', 'pw');
    });

    it('never uses an email from the request and refuses when the accounts are not linked', async () => {
      mocks.customerApiFetch.mockResolvedValue({ linked: false, otherLoginEmail: null });
      expect(
        await switchAccountAction(
          {},
          form({ target: 'business', password: 'pw', email: 'x@example.com' }),
        ),
      ).toEqual({ error: 'not_linked' });
      expect(mocks.business).not.toHaveBeenCalled();
    });

    it('a wrong password is a generic failure; an empty one is refused before any call', async () => {
      mocks.customerApiFetch.mockResolvedValue({
        linked: true,
        otherLoginEmail: 'biz@example.com',
      });
      mocks.business.mockResolvedValue('invalid');
      expect(await switchAccountAction({}, form({ target: 'business', password: 'bad' }))).toEqual({
        error: 'invalid',
      });
      mocks.business.mockResolvedValue('rate_limited');
      expect(await switchAccountAction({}, form({ target: 'business', password: 'bad' }))).toEqual({
        error: 'rate_limited',
      });
      mocks.customerApiFetch.mockClear();
      expect(await switchAccountAction({}, form({ target: 'business', password: '' }))).toEqual({
        error: 'invalid',
      });
      expect(mocks.customerApiFetch).not.toHaveBeenCalled();
    });
  });
});
