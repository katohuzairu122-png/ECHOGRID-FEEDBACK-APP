import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  fetch: vi.fn(),
  redirect: vi.fn((to: string) => { throw Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;' + to + ';307;' }); }),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: h.fetch }));

import { ApiError } from '@/lib/api-error';
import { acceptLegalAction } from './legal-acceptance';

const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const ids = { termsVersionId: '141664f8-1ef4-4872-b445-fca151ba65aa', privacyVersionId: '241664f8-1ef4-4872-b445-fca151ba65aa', legalLocale: 'en' };

beforeEach(() => vi.clearAllMocks());

describe('LEGAL-CENTER-01D re-acceptance action', () => {
  it('requires the explicit Terms tick and the shown version ids before any API call', async () => {
    expect(await acceptLegalAction({}, form(ids))).toEqual({ error: 'required' });
    expect(await acceptLegalAction({}, form({ acceptTerms: 'on' }))).toEqual({ error: 'stale' });
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it('posts the ids with marketing only when chosen, then returns to the dashboard', async () => {
    h.fetch.mockResolvedValue({});
    await expect(acceptLegalAction({}, form({ ...ids, acceptTerms: 'on' }))).rejects.toMatchObject({ digest: expect.stringContaining('/loyalty/dashboard') });
    expect(JSON.parse(h.fetch.mock.calls[0]![1].body)).toEqual({ termsVersionId: ids.termsVersionId, privacyVersionId: ids.privacyVersionId, marketing: false, locale: 'en' });
    await expect(acceptLegalAction({}, form({ ...ids, acceptTerms: 'on', marketingOptIn: 'on' }))).rejects.toBeTruthy();
    expect(JSON.parse(h.fetch.mock.calls[1]![1].body).marketing).toBe(true);
  });
  it('maps stale, required and unexpected failures to translatable codes and never redirects', async () => {
    h.fetch.mockRejectedValueOnce(new ApiError('stale', 409, 'LEGAL_VERSION_STALE'))
      .mockRejectedValueOnce(new ApiError('req', 422, 'LEGAL_ACCEPTANCE_REQUIRED'))
      .mockRejectedValueOnce(new Error('boom'));
    const ok = form({ ...ids, acceptTerms: 'on' });
    expect(await acceptLegalAction({}, ok)).toEqual({ error: 'stale' });
    expect(await acceptLegalAction({}, ok)).toEqual({ error: 'required' });
    expect(await acceptLegalAction({}, ok)).toEqual({ error: 'unavailable' });
  });
});
