import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: fetchMock }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { ApiError } from '@/lib/api-error';
import { loadCardQrAction } from './loyalty-customer';

describe('loadCardQrAction', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('reuses the existing customer-qr endpoint (no second credential system)', async () => {
    fetchMock.mockResolvedValue({ token: 't', expiresAt: '2030-01-01T00:00:00.000Z' });
    await expect(loadCardQrAction()).resolves.toEqual({ status: 'ok', token: 't', expiresAt: '2030-01-01T00:00:00.000Z' });
    expect(fetchMock).toHaveBeenCalledWith('/loyalty/me/customer-qr', { cache: 'no-store' });
  });

  it.each([401, 403])('maps %s to unauthorized', async (status) => {
    fetchMock.mockRejectedValue(new ApiError('no', status));
    expect(await loadCardQrAction()).toEqual({ status: 'unauthorized' });
  });

  it.each([404, 500, 503])('maps %s to unavailable', async (status) => {
    fetchMock.mockRejectedValue(new ApiError('x', status));
    expect(await loadCardQrAction()).toEqual({ status: 'unavailable' });
  });

  it('maps a network failure to unavailable', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await loadCardQrAction()).toEqual({ status: 'unavailable' });
  });
});
