import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';

const mocks = vi.hoisted(() => ({ api: vi.fn(), business: vi.fn() }));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));
vi.mock('@/lib/business', () => ({ getActiveBusinessQuiet: mocks.business }));

import { GET } from './route';

const businessId = 'a0000000-0000-0000-0000-000000000001';
const data = { businessId, since: '2026-12-16T12:00:00.000Z', until: '2026-12-17T12:00:00.000Z', total: 0, canMessage: true, members: [] };
describe('member enrollment attention proxy', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.business.mockReset();
    mocks.business.mockResolvedValue({ id: businessId });
  });
  it('scopes the read to the server-selected business', async () => {
    mocks.api.mockResolvedValue(data);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('no-store');
    expect(await r.json()).toEqual(data);
    expect(mocks.api).toHaveBeenCalledWith('/notifications/member-enrollments', { businessId, cache: 'no-store' });
  });
  it('does not query without an active business', async () => {
    mocks.business.mockResolvedValue(null);
    expect((await GET()).status).toBe(403);
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it.each([401, 403])('propagates denial %s without data', async (status) => {
    mocks.api.mockRejectedValue(new ApiError('Denied', status));
    const r = await GET();
    expect(r.status).toBe(status);
    expect(await r.json()).toBeNull();
  });
  it('refuses mismatched business data', async () => {
    mocks.api.mockResolvedValue({ ...data, businessId: 'a0000000-0000-0000-0000-000000000002' });
    expect((await GET()).status).toBe(503);
  });
});
