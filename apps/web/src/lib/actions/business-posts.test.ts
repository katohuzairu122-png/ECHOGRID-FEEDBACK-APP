import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const m = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'biz-1' }) }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(message: string, public status = 500, public code?: string) { super(message); } }
  return { ApiError, apiFetch: m.api };
});

import { ApiError } from '@/lib/api-client';
import { savePostAction } from './business-posts';

const form = (intent: string, handle = '') => {
  const f = new FormData();
  f.set('body', 'Fresh croissants'); f.set('contentLocale', 'en'); f.set('intent', intent);
  if (handle) f.set('handle', handle);
  return f;
};

describe('savePostAction intents', () => {
  beforeEach(() => m.api.mockReset());

  it('"Save draft" only saves: it never calls submit', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' });
    expect(await savePostAction({}, form('draft'))).toEqual({ ok: true, handle: 'H' });
    expect(m.api).toHaveBeenCalledTimes(1);
    expect(String(m.api.mock.calls[0]![0])).not.toContain('/submit');
  });

  it('"Save and submit for review" saves, then submits for MODERATION (never publishes)', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockResolvedValueOnce({});
    expect(await savePostAction({}, form('submit'))).toEqual({ ok: true, handle: 'H' });
    expect(m.api.mock.calls.map((c) => String(c[0]))).toEqual(['/network/business-posts', '/network/business-posts/H/submit']);
  });

  it('keeps the draft and names the unmet requirement when submission is refused', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockRejectedValueOnce(new ApiError('x', 409, 'NETWORK_PROFILE_NOT_PUBLISHED'));
    expect(await savePostAction({}, form('submit'))).toEqual({ error: 'profile', handle: 'H', saved: true });
    m.api.mockReset();
    m.api.mockResolvedValueOnce({ handle: 'H' }).mockRejectedValueOnce(new ApiError('x', 409, 'NETWORK_BUSINESS_INACTIVE'));
    expect((await savePostAction({}, form('submit'))).error).toBe('inactive');
  });

  it('a second attempt edits the saved draft (PUT) instead of creating a duplicate', async () => {
    m.api.mockResolvedValueOnce({ handle: 'H' });
    await savePostAction({}, form('submit', 'H'));
    expect(m.api.mock.calls[0]![0]).toBe('/network/business-posts/H/draft');
    expect((m.api.mock.calls[0]![1] as { method: string }).method).toBe('PUT');
  });

  it('a failed save never reaches submit', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 422, 'NETWORK_CONTENT_INVALID'));
    expect(await savePostAction({}, form('submit'))).toEqual({ error: 'invalid' });
    expect(m.api).toHaveBeenCalledTimes(1);
  });
});
