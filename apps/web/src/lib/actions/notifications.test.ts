import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { updateNotificationSettingsAction } from './notifications';

const mocks = vi.hoisted(() => ({ api: vi.fn(), business: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: mocks.business }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

function settings() {
  const data = new FormData();
  data.set('emailEnabled', 'on');
  data.set('maxSmsPerDay', '25');
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.business.mockResolvedValue({ id: 'fixture-business' });
});

describe('notification settings error localization contract', () => {
  it('requires an active business before writing', async () => {
    mocks.business.mockResolvedValue(null);
    expect(await updateNotificationSettingsAction({}, settings())).toHaveProperty('errorKind', 'noBusiness');
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it.each([403, 500])('classifies API status %s without exposing backend details', async (status) => {
    mocks.api.mockRejectedValue(new ApiError('private backend details', status));
    const result = await updateNotificationSettingsAction({}, settings());
    expect(result.errorKind).toBe(status === 403 ? 'forbidden' : 'other');
    expect(result.error).not.toContain('private');
    expect(result.success).toBeUndefined();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it('preserves the authorized settings payload and refresh on success', async () => {
    mocks.api.mockResolvedValue({});
    expect(await updateNotificationSettingsAction({}, settings())).toEqual({ success: true });
    expect(mocks.api).toHaveBeenCalledExactlyOnceWith('/notifications/settings', {
      method: 'PATCH', businessId: 'fixture-business',
      body: JSON.stringify({ emailEnabled: true, smsEnabled: false, maxSmsPerDay: 25 }),
    });
    expect(mocks.revalidate).toHaveBeenCalledExactlyOnceWith('/dashboard/notifications');
  });
});
