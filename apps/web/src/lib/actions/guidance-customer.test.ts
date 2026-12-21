import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ publicFetch: vi.fn(), customerFetch: vi.fn(), disclosure: vi.fn(), card: vi.fn() }));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: m.publicFetch }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: m.customerFetch }));
vi.mock('@/lib/legal/join-disclosure', () => ({ loadJoinDisclosure: m.disclosure }));
vi.mock('./loyalty-customer', () => ({ loadCardQrAction: m.card }));

import { resolveGuidedQrAction } from './guidance-customer';

const token = 'abcdefgh.ijklmnop.qrstuvwx';
beforeEach(() => {
  vi.resetAllMocks();
  m.publicFetch.mockResolvedValue({ businessName: 'Synthetic business', branchName: 'Synthetic branch' });
  m.disclosure.mockResolvedValue(null);
});

describe('guided QR resolution', () => {
  it('rejects arbitrary identifiers before API access', async () => {
    expect(await resolveGuidedQrAction('some-business-id')).toEqual({ status: 'unavailable' });
    expect(m.publicFetch).not.toHaveBeenCalled();
    expect(m.customerFetch).not.toHaveBeenCalled();
  });
  it('only offers enrollment on the backend action and loads canonical disclosure', async () => {
    m.customerFetch.mockResolvedValueOnce({ membershipStatus: 'none', actions: ['JOIN_LOYALTY'] });
    expect(await resolveGuidedQrAction(token)).toMatchObject({ status: 'join', token, disclosure: null });
    expect(m.customerFetch).toHaveBeenCalledWith('/loyalty/me/actions/resolve-business', expect.objectContaining({ body: JSON.stringify({ businessQrToken: token }) }), '/loyalty/' + token);
    expect(m.disclosure).toHaveBeenCalledWith({ qrToken: token }, '/loyalty/' + token);
    expect(m.card).not.toHaveBeenCalled();
  });
  it('rejects restricted membership', async () => {
    m.customerFetch.mockResolvedValueOnce({ membershipStatus: 'none', actions: ['LEAVE_FEEDBACK'] });
    expect(await resolveGuidedQrAction(token)).toEqual({ status: 'unavailable' });
    expect(m.disclosure).not.toHaveBeenCalled();
    expect(m.card).not.toHaveBeenCalled();
  });
  it('verifies existing active membership and loads the authentic card', async () => {
    m.customerFetch.mockResolvedValueOnce({ membershipStatus: 'active', actions: ['OPEN_LOYALTY_CARD'], businessId: 'backend-business' })
      .mockResolvedValueOnce({ account: { points: 25 } }).mockResolvedValueOnce([{ name: 'Coffee', pointsCost: 10 }]);
    m.card.mockResolvedValueOnce({ status: 'ok', token: 'card-token', expiresAt: '2026-12-22T00:00:00Z' });
    expect(await resolveGuidedQrAction(token)).toMatchObject({ status: 'member', points: 25, rewards: [{ name: 'Coffee' }], card: { token: 'card-token' } });
    expect(m.customerFetch).toHaveBeenCalledWith('/loyalty/me/accounts/backend-business', { cache: 'no-store' }, '/loyalty/' + token);
    expect(m.disclosure).not.toHaveBeenCalled();
  });
  it('does not assert completion if card retrieval fails', async () => {
    m.customerFetch.mockResolvedValueOnce({ membershipStatus: 'active', actions: ['OPEN_LOYALTY_CARD'], businessId: 'backend-business' })
      .mockResolvedValueOnce({ account: { points: 0 } }).mockResolvedValueOnce([]);
    m.card.mockResolvedValueOnce({ status: 'unavailable' });
    expect(await resolveGuidedQrAction(token)).toEqual({ status: 'unavailable' });
  });
});
