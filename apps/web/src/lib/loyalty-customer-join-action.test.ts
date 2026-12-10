import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const customerApiFetch = vi.fn();
vi.mock('@/lib/customer-api-client', () => ({
  customerApiFetch: (...a: unknown[]) => customerApiFetch(...a),
}));
// The action only needs the error class from api-client; keep the session/cookie machinery out of this unit test.
vi.mock('@/lib/api-client', async () => ({ ApiError: (await import('./api-error')).ApiError }));

vi.mock('@/lib/legal/legal-acceptance-api', () => ({ legalLocale: async () => 'fr' }));

import { ApiError } from './api-error';
import { enrollFromQrAction, joinAndCheckinAction, joinAssistedAction, joinLoyaltyAction } from './actions/loyalty-customer';

const ACCOUNT = { id: 'acc-1', businessId: 'biz-1', points: 10 };

describe('joinLoyaltyAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the explicit acceptance and the consent wording version the customer was shown', async () => {
    customerApiFetch.mockResolvedValue({ loyaltyAccount: ACCOUNT });

    await expect(joinLoyaltyAction('qr-token', true)).resolves.toEqual(ACCOUNT);

    expect(customerApiFetch).toHaveBeenCalledWith(
      '/customer-memberships/join',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ qrToken: 'qr-token', consentAccepted: true, consentVersion: 'v1' }),
      }),
      '/loyalty/qr-token',
    );
  });

  it.each([[false], [undefined], ['true'], [1]])(
    'refuses %s without calling the API: the consent box is not the only guard',
    async (value) => {
      await expect(joinLoyaltyAction('qr-token', value as never)).rejects.toMatchObject({
        status: 400,
        code: 'CONSENT_REQUIRED',
      });
      expect(customerApiFetch).not.toHaveBeenCalled();
    },
  );
});

describe('joinAndCheckinAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not check in, and reports the refusal, when the join was not accepted', async () => {
    const result = await joinAndCheckinAction('qr-token', false);

    expect(result).toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(result.account).toBeUndefined();
    expect(customerApiFetch).not.toHaveBeenCalled();
  });

  it('joins with consent, then checks in', async () => {
    customerApiFetch
      .mockResolvedValueOnce({ loyaltyAccount: ACCOUNT })
      .mockResolvedValueOnce(ACCOUNT);

    const result = await joinAndCheckinAction('qr-token', true);

    expect(result).toEqual({ account: ACCOUNT });
    expect(customerApiFetch).toHaveBeenNthCalledWith(
      1,
      '/customer-memberships/join',
      expect.objectContaining({ method: 'POST' }),
      '/loyalty/qr-token',
    );
    expect(customerApiFetch).toHaveBeenNthCalledWith(
      2,
      '/loyalty/me/checkin',
      expect.objectContaining({ body: JSON.stringify({ qrToken: 'qr-token' }) }),
      '/loyalty/qr-token?autocheckin=1',
    );
  });

  it('surfaces an API refusal of the join (for example a missing verified phone) instead of checking in', async () => {
    customerApiFetch.mockRejectedValueOnce(
      new ApiError('Verify your phone number to continue.', 403, 'PHONE_VERIFICATION_REQUIRED'),
    );

    const result = await joinAndCheckinAction('qr-token', true);

    expect(result).toEqual({
      error: 'Verify your phone number to continue.',
      code: 'PHONE_VERIFICATION_REQUIRED',
    });
    expect(customerApiFetch).toHaveBeenCalledTimes(1);
  });
});

describe('enrollFromQrAction', () => {
  beforeEach(() => vi.clearAllMocks());
  it('joins without invoking check-in', async () => {
    customerApiFetch.mockResolvedValueOnce({ loyaltyAccount: ACCOUNT });
    await expect(enrollFromQrAction('qr-token', true)).resolves.toEqual({ joined: true });
    expect(customerApiFetch).toHaveBeenCalledTimes(1);
  });
  it('distinguishes phone verification from other refusals', async () => {
    customerApiFetch.mockRejectedValueOnce(new ApiError('Verify phone', 403, 'PHONE_VERIFICATION_REQUIRED'));
    await expect(enrollFromQrAction('qr-token', true)).resolves.toEqual({ joined: false, phoneRequired: true });
    customerApiFetch.mockRejectedValueOnce(new Error('offline'));
    await expect(enrollFromQrAction('qr-token', true)).resolves.toEqual({ joined: false, phoneRequired: false });
  });
});

describe('LEGAL-CENTER-01E programme disclosure on join', () => {
  beforeEach(() => vi.clearAllMocks());
  const DIGEST = 'a'.repeat(64);

  it('sends the reviewed disclosure digest with the language it was shown in', async () => {
    customerApiFetch.mockResolvedValue({ loyaltyAccount: ACCOUNT });
    await joinLoyaltyAction('qr-token', true, DIGEST);
    expect(customerApiFetch).toHaveBeenCalledWith(
      '/customer-memberships/join',
      expect.objectContaining({
        body: JSON.stringify({ qrToken: 'qr-token', consentAccepted: true, consentVersion: 'v1', disclosureDigest: DIGEST, locale: 'fr' }),
      }),
      '/loyalty/qr-token',
    );
  });

  it('never forwards a malformed digest from the browser', async () => {
    customerApiFetch.mockResolvedValue({ loyaltyAccount: ACCOUNT });
    await joinLoyaltyAction('qr-token', true, 'not-a-digest');
    expect(customerApiFetch).toHaveBeenCalledWith(
      '/customer-memberships/join',
      expect.objectContaining({ body: JSON.stringify({ qrToken: 'qr-token', consentAccepted: true, consentVersion: 'v1' }) }),
      '/loyalty/qr-token',
    );
  });

  it('reports a stale or missing disclosure so the screen can reload it', async () => {
    customerApiFetch.mockRejectedValueOnce(new ApiError('The programme details changed.', 409, 'JOIN_DISCLOSURE_STALE'));
    await expect(enrollFromQrAction('qr-token', true, DIGEST)).resolves.toEqual({ joined: false, phoneRequired: false, code: 'JOIN_DISCLOSURE_STALE' });
    customerApiFetch.mockRejectedValueOnce(new ApiError('Review the programme.', 422, 'JOIN_DISCLOSURE_REQUIRED'));
    await expect(enrollFromQrAction('qr-token', true)).resolves.toEqual({ joined: false, phoneRequired: false, code: 'JOIN_DISCLOSURE_REQUIRED' });
  });

  it('sends the digest on an assisted join too', async () => {
    customerApiFetch.mockResolvedValue({ loyaltyAccount: ACCOUNT });
    await joinAssistedAction('invite-token', true, DIGEST);
    expect(customerApiFetch).toHaveBeenCalledWith(
      '/customer-memberships/join-assisted',
      expect.objectContaining({ body: JSON.stringify({ inviteToken: 'invite-token', consentAccepted: true, consentVersion: 'v1', disclosureDigest: DIGEST, locale: 'fr' }) }),
      '/loyalty/invite/invite-token',
    );
  });
});
