import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
const mocks = vi.hoisted(() => ({ api: vi.fn(), business: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: mocks.business }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

import { grantWelcomeGift } from './welcome-gift-action';

const businessId = 'a0000000-0000-4000-8000-000000000001';
const eventId = 'a0000000-0000-4000-8000-000000000002';
function form(points = '17', confirmed = true) {
  const data = new FormData();
  data.set('points', points);
  if (confirmed) data.set('confirm', 'yes');
  return data;
}
describe('welcome gift server action', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.business.mockReset();
    mocks.revalidate.mockReset();
    mocks.business.mockResolvedValue({ id: businessId });
  });
  it('requires explicit confirmation and positive integral points', async () => {
    for (const data of [form('17', false), form('0'), form('-1'), form('1.5'), form('100001')]) {
      expect(await grantWelcomeGift(businessId, eventId, {}, data)).toEqual({ error: 'invalid' });
    }
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('refuses cross-business form replay and malformed event IDs', async () => {
    expect(await grantWelcomeGift(eventId, eventId, {}, form())).toEqual({ error: 'unavailable' });
    expect(await grantWelcomeGift(businessId, '../bad', {}, form())).toEqual({ error: 'unavailable' });
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('reports committed grants and exact replays, never optimistic success', async () => {
    for (const replayed of [false, true]) {
      mocks.api.mockResolvedValue({ points: 17, replayed });
      expect(await grantWelcomeGift(businessId, eventId, {}, form())).toEqual({ points: 17 });
    }
    expect(mocks.api).toHaveBeenCalledWith(`/notifications/member-enrollments/${eventId}/welcome-gift`, {
      method: 'POST', businessId, body: JSON.stringify({ points: 17, confirm: true }),
    });
    mocks.api.mockResolvedValue({ points: 18, replayed: false });
    expect(await grantWelcomeGift(businessId, eventId, {}, form())).toEqual({ error: 'failed' });
  });
  it('distinguishes a previously granted gift from an uncertain result', async () => {
    mocks.api.mockRejectedValue(new ApiError('Given', 409, 'WELCOME_GIFT_ALREADY_GRANTED'));
    expect(await grantWelcomeGift(businessId, eventId, {}, form())).toEqual({ error: 'alreadyGiven' });
    mocks.api.mockRejectedValue(new Error('offline'));
    expect(await grantWelcomeGift(businessId, eventId, {}, form())).toEqual({ error: 'failed' });
  });
});
