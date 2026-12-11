import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ fetch: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: h.fetch }));
vi.mock('next/cache', () => ({ revalidatePath: h.revalidate }));
vi.mock('@/lib/legal/legal-acceptance-api', () => ({ legalLocale: async () => 'fr' }));
import { ApiError } from '@/lib/api-error';
import { cancelRequestAction, fileRequestAction, setPlatformMarketingAction, withdrawBusinessMarketingAction, withdrawDiscoverabilityAction, withdrawLoyaltyAction } from './privacy-center';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const ID = '11111111-1111-4111-8111-111111111111';
beforeEach(() => { vi.clearAllMocks(); h.fetch.mockResolvedValue({}); });

describe('privacy center actions (LEGAL-CENTER-01H)', () => {
  it('sends the preference with its precondition and reports success only after the API confirms', async () => {
    expect(await setPlatformMarketingAction({}, form({ desired: 'withdrawn', expected: 'granted' }))).toEqual({ ok: 'saved' });
    expect(h.fetch).toHaveBeenCalledWith('/privacy-center/preferences/platform-marketing', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ desired: 'withdrawn', expected: 'granted' }) }), expect.any(String));
  });
  it('maps a stale view to "stale", refreshes the page and never claims success', async () => {
    h.fetch.mockRejectedValue(new ApiError('x', 409, 'PREFERENCE_STALE'));
    expect(await setPlatformMarketingAction({}, form({ desired: 'granted', expected: 'none' }))).toEqual({ error: 'stale' });
    expect(h.revalidate).toHaveBeenCalled();
  });
  it('reports a failure without success for any other error', async () => {
    h.fetch.mockRejectedValue(new ApiError('x', 500, 'BOOM'));
    expect(await setPlatformMarketingAction({}, form({ desired: 'granted', expected: 'none' }))).toEqual({ error: 'failed' });
  });
  it('rejects extra or forged fields before any API call (no customer id, no purpose)', async () => {
    expect(await setPlatformMarketingAction({}, form({ desired: 'granted', expected: 'none', customerId: ID }))).toEqual({ error: 'invalid' });
    expect(await setPlatformMarketingAction({}, form({ desired: 'granted', expected: 'bogus' }))).toEqual({ error: 'invalid' });
    expect(await withdrawBusinessMarketingAction({}, form({ businessId: 'x', channel: 'email' }))).toEqual({ error: 'invalid' });
    expect(await withdrawBusinessMarketingAction({}, form({ businessId: ID, channel: 'carrier-pigeon' }))).toEqual({ error: 'invalid' });
    expect(await withdrawLoyaltyAction({}, form({ id: ID }))).toEqual({ error: 'invalid' }); // needs explicit confirmation
    expect(await withdrawDiscoverabilityAction({}, form({ expected: 'false' }))).toEqual({ error: 'invalid' }); // only a withdrawal of a visible profile
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it('withdraws a loyalty permission through the existing consent revoke only after confirmation', async () => {
    expect(await withdrawLoyaltyAction({}, form({ id: ID, confirmed: 'yes' }))).toEqual({ ok: 'left' });
    expect(h.fetch).toHaveBeenCalledWith(`/consents/${ID}/revoke`, { method: 'POST' }, expect.any(String));
  });
  it('files only known request kinds, with the page language, and returns the reference the API issued', async () => {
    h.fetch.mockResolvedValue({ ref: 'PRV-AAAAAAAAAAAA' });
    expect(await fileRequestAction({}, form({ kind: 'access', details: ' please ' }))).toEqual({ ok: 'received', ref: 'PRV-AAAAAAAAAAAA' });
    expect(JSON.parse(h.fetch.mock.calls[0]![1].body)).toEqual({ kind: 'access', locale: 'fr', details: 'please' });
    expect(await fileRequestAction({}, form({ kind: 'erasure', details: '' }))).toEqual({ error: 'invalid' });
    expect(await fileRequestAction({}, form({ kind: 'access', details: 'x'.repeat(2001) }))).toEqual({ error: 'invalid' });
  });
  it('reports a duplicate open request distinctly', async () => {
    h.fetch.mockRejectedValue(new ApiError('x', 409, 'PRIVACY_REQUEST_OPEN'));
    expect(await fileRequestAction({}, form({ kind: 'access', details: '' }))).toEqual({ error: 'open' });
  });
  it('cancels only a well-formed reference', async () => {
    expect(await cancelRequestAction({}, form({ ref: '../x' }))).toEqual({ error: 'invalid' });
    expect(await cancelRequestAction({}, form({ ref: 'PRV-AAAAAAAAAAAA' }))).toEqual({ ok: 'cancelled' });
  });
});
