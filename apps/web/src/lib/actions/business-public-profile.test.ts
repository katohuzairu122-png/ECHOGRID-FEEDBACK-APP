import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
const business = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: () => business() }));

import { ApiError } from '@/lib/api-error';
import { businessPublicProfileAction } from './business-public-profile';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const content = JSON.stringify({ websiteUrl: null, translations: [{ locale: 'en', displayName: 'Cafe Aroma' }], locations: [{ kind: 'place', label: 'Main', countryCode: 'GB', city: 'London' }] });

describe('businessPublicProfileAction (A11)', () => {
  beforeEach(() => { apiFetch.mockReset(); business.mockResolvedValue({ id: 'biz-1' }); });

  it('save sends the draft to the existing draft route for the ACTIVE business, with the version, and does not submit', async () => {
    apiFetch.mockResolvedValueOnce({ revisionId: 'r1' });
    expect(await businessPublicProfileAction({}, form({ intent: 'save', content, version: '3' }))).toEqual({ done: 'saved' });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [path, opts] = apiFetch.mock.calls[0]!;
    expect(path).toBe('/business-profile/draft');
    expect(opts).toMatchObject({ businessId: 'biz-1', method: 'PUT' });
    expect(JSON.parse(opts.body)).toMatchObject({ expectedVersion: 3, translations: [{ displayName: 'Cafe Aroma' }] });
  });

  it('saveSubmit (the opt-in) saves the draft, then submits exactly that revision', async () => {
    apiFetch.mockResolvedValueOnce({ revisionId: 'r9' }).mockResolvedValueOnce({});
    expect(await businessPublicProfileAction({}, form({ intent: 'saveSubmit', content, version: '0' }))).toEqual({ done: 'submitted' });
    expect(apiFetch.mock.calls[1]![0]).toBe('/business-profile/submit');
    expect(JSON.parse(apiFetch.mock.calls[1]![1].body)).toEqual({ revisionId: 'r9' });
  });

  it('a submit never happens when saving the draft failed', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError('bad', 422, 'PROFILE_VALIDATION_FAILED'));
    expect(await businessPublicProfileAction({}, form({ intent: 'saveSubmit', content }))).toEqual({ errorCode: 'INVALID' });
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('withdraw and republish post to their own routes', async () => {
    apiFetch.mockResolvedValue({});
    expect(await businessPublicProfileAction({}, form({ intent: 'withdraw', version: '4' }))).toEqual({ done: 'withdrawn' });
    expect(await businessPublicProfileAction({}, form({ intent: 'republish', version: '5' }))).toEqual({ done: 'republished' });
    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual(['/business-profile/withdraw', '/business-profile/republish']);
  });

  it('rejects malformed content before calling the API, and unknown intents', async () => {
    for (const bad of ['', 'not json', '[]', '{"translations":[]}', 'x'.repeat(70_000)]) {
      expect((await businessPublicProfileAction({}, form({ intent: 'save', content: bad }))).errorCode).toBe('INVALID');
    }
    expect((await businessPublicProfileAction({}, form({ intent: 'delete-everything' }))).errorCode).toBe('FAILED');
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('needs an active business and takes no business id from the form', async () => {
    business.mockResolvedValueOnce(null);
    expect((await businessPublicProfileAction({}, form({ intent: 'save', content }))).errorCode).toBe('NO_BUSINESS');
    apiFetch.mockResolvedValueOnce({ revisionId: 'r' });
    await businessPublicProfileAction({}, form({ intent: 'save', content, businessId: 'someone-else' }));
    expect(apiFetch.mock.calls[0]![1].businessId).toBe('biz-1');
  });

  it('maps API refusals to stable codes, never raw server text', async () => {
    for (const [status, code] of [[403, 'NOT_ALLOWED'], [404, 'UNAVAILABLE'], [500, 'FAILED']] as const) {
      apiFetch.mockRejectedValueOnce(new ApiError('secret detail', status));
      expect(await businessPublicProfileAction({}, form({ intent: 'withdraw' }))).toEqual({ errorCode: code });
    }
  });

  it('tells the three kinds of 409 apart by the API code, so only a stale version says to reload', async () => {
    for (const [apiCode, code] of [
      ['PROFILE_VERSION_CONFLICT', 'CONFLICT'],
      ['PROFILE_REVIEW_PENDING', 'REVIEW_PENDING'],
      ['PROFILE_STATE_CONFLICT', 'STATE_CONFLICT'],
      [undefined, 'STATE_CONFLICT'],
    ] as const) {
      apiFetch.mockRejectedValueOnce(new ApiError('secret detail', 409, apiCode));
      expect(await businessPublicProfileAction({}, form({ intent: 'withdraw' }))).toEqual({ errorCode: code });
    }
  });

  it('keeps the saved draft message path: a refused submit after a successful save still returns the review-pending code', async () => {
    apiFetch.mockResolvedValueOnce({ revisionId: 'r' });
    apiFetch.mockRejectedValueOnce(new ApiError('x', 409, 'PROFILE_REVIEW_PENDING'));
    expect(await businessPublicProfileAction({}, form({ intent: 'saveSubmit', content }))).toEqual({ errorCode: 'REVIEW_PENDING' });
  });
});
