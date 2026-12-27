import { beforeEach, expect, it, vi } from 'vitest';
import { starterLoyaltyAction, type StarterFormState } from './starter-loyalty';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn() }));

const pair = {
  programmeId: '11111111-1111-4111-8111-111111111111',
  rewardId: '22222222-2222-4222-8222-222222222222',
};
const prev: StarterFormState = { ...pair, saved: 'draft' };
function form() {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...pair, intent: 'draft', pointsPerCurrencyUnit: '1', pointsPerCheckin: '0', rewardName: 'Free coffee', rewardThreshold: '100' })) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActiveBusiness).mockResolvedValue({ id: 'business', defaultCurrency: 'USD' } as Awaited<ReturnType<typeof getActiveBusiness>>);
});

it('preserves both acknowledged IDs after local validation and later API failure', async () => {
  const invalid = form();
  invalid.set('rewardName', '');
  const failure = await starterLoyaltyAction(prev, invalid);
  expect(failure).toMatchObject({ ...pair, errorCode: 'INVALID' });
  expect(apiFetch).not.toHaveBeenCalled();
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('network unavailable'));
  const offline = await starterLoyaltyAction(failure, form());
  expect(offline).toMatchObject({ ...pair, errorCode: 'FAILED' });
  vi.mocked(apiFetch).mockResolvedValueOnce({ ...pair, status: 'draft' });
  expect(await starterLoyaltyAction(offline, form())).toEqual({ ...pair, saved: 'draft' });
  expect(JSON.parse(String(vi.mocked(apiFetch).mock.calls.at(-1)?.[1]?.body))).toMatchObject(pair);
});

it('refuses lost, partial, changed or malformed draft identifiers rather than creating a duplicate', async () => {
  const lost = form(); lost.delete('programmeId'); lost.delete('rewardId');
  const partial = form(); partial.delete('rewardId');
  const changed = form(); changed.set('rewardId', '33333333-3333-4333-8333-333333333333');
  const malformed = form(); malformed.set('rewardId', 'not-a-uuid');
  for (const data of [lost, partial, changed, malformed]) {
    expect(await starterLoyaltyAction(prev, data)).toMatchObject({ ...pair, errorCode: 'INVALID' });
  }
  expect(apiFetch).not.toHaveBeenCalled();
});
