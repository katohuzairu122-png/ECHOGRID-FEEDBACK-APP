import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ api: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`REDIRECT:${to}`); }), revalidate: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: mocks.api }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

import { markAllRewardNotificationsReadAction, openRewardNotificationAction } from './reward-notifications';

const id = '11111111-1111-4111-8111-111111111111';
const biz = '22222222-2222-4222-8222-222222222222';
const form = (entries: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(entries)) f.set(k, v); return f; };
beforeEach(() => { vi.clearAllMocks(); mocks.redirect.mockImplementation((to: string) => { throw new Error(`REDIRECT:${to}`); }); });

describe('reward notification actions (REWARD-NOTIFY-01)', () => {
  it('marks the notification read, then opens that business’s loyalty account', async () => {
    mocks.api.mockResolvedValue({});
    await expect(openRewardNotificationAction(form({ id, businessId: biz }))).rejects.toThrow(`REDIRECT:/loyalty/dashboard/${biz}`);
    expect(mocks.api).toHaveBeenCalledExactlyOnceWith(`/loyalty/me/notifications/${id}/read`, { method: 'POST' }, '/loyalty/dashboard/notifications');
  });

  it('still opens the account when marking read fails', async () => {
    mocks.api.mockRejectedValue(new Error('network'));
    await expect(openRewardNotificationAction(form({ id, businessId: biz }))).rejects.toThrow(`REDIRECT:/loyalty/dashboard/${biz}`);
  });

  it('refuses forged ids and unknown fields before any request', async () => {
    await expect(openRewardNotificationAction(form({ id: 'x', businessId: biz }))).rejects.toThrow('REDIRECT:/loyalty/dashboard/notifications');
    await expect(openRewardNotificationAction(form({ id, businessId: biz, customerId: 'attacker' }))).rejects.toThrow('REDIRECT:/loyalty/dashboard/notifications');
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it('mark all read succeeds, reports failure, and takes no fields', async () => {
    mocks.api.mockResolvedValueOnce({});
    expect(await markAllRewardNotificationsReadAction({}, form({}))).toEqual({});
    expect(mocks.api).toHaveBeenCalledWith('/loyalty/me/notifications/read-all', { method: 'POST' }, '/loyalty/dashboard/notifications');
    mocks.api.mockRejectedValueOnce(new Error('down'));
    expect(await markAllRewardNotificationsReadAction({}, form({}))).toEqual({ error: 'unavailable' });
    expect(await markAllRewardNotificationsReadAction({}, form({ customerId: 'x' }))).toEqual({ error: 'invalid' });
  });
});
