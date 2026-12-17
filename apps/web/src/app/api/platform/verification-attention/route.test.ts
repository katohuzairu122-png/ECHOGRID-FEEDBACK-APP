import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));

import { GET } from './route';

describe('platform verification attention proxy', () => {
  // Braces matter: a function returned from beforeEach is run as teardown, which would call the rejecting mock.
  beforeEach(() => {
    mocks.api.mockReset();
  });

  it('returns only the authoritative count and forbids caching', async () => {
    mocks.api.mockResolvedValue({ pending: 247, ignored: 'private' });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ pending: 247 });
    expect(mocks.api).toHaveBeenCalledWith('/platform/business-verifications/queue/count', { cache: 'no-store' });
  });

  it('preserves a genuine zero', async () => {
    mocks.api.mockResolvedValue({ pending: 0 });
    expect(await (await GET()).json()).toEqual({ pending: 0 });
  });

  it.each([401, 403])('does not disclose data on authorization failure %s', async (status) => {
    mocks.api.mockRejectedValue(new ApiError('Denied', status));
    const response = await GET();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ pending: null });
  });

  it.each([-1, 1.5, '3', null, undefined])('rejects invalid counts %s', async (pending) => {
    mocks.api.mockResolvedValue({ pending });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ pending: null });
  });

  it('never reports an outage as zero pending', async () => {
    mocks.api.mockRejectedValue(new Error('offline'));
    expect((await GET()).status).toBe(503);
  });
});
