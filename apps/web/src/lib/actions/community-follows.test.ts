import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setFollowAction } from './community-follows';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const fetcher = vi.mocked(customerApiFetch);
const form = (follow: 'yes' | 'no') => { const f = new FormData(); f.set('handle', 'A'.repeat(22)); f.set('follow', follow); return f; };
beforeEach(() => vi.resetAllMocks());

/** OPS-COR-01E: a verified-phone refusal is reported as such, not as a generic failure. */
describe('setFollowAction denial handling', () => {
  it('maps PHONE_VERIFICATION_REQUIRED to verify', async () => {
    fetcher.mockRejectedValue(new ApiError('Verify your phone number to continue.', 403, 'PHONE_VERIFICATION_REQUIRED'));
    expect(await setFollowAction({}, form('yes'))).toEqual({ error: 'verify' });
  });
  it('keeps other failures generic and the limit and gone cases distinct', async () => {
    fetcher.mockRejectedValue(new ApiError('No.', 403, 'SOMETHING_ELSE'));
    expect(await setFollowAction({}, form('yes'))).toEqual({ error: 'unavailable' });
    fetcher.mockRejectedValue(new ApiError('Limit', 409, 'NETWORK_FOLLOW_LIMIT'));
    expect(await setFollowAction({}, form('yes'))).toEqual({ error: 'limit' });
    fetcher.mockRejectedValue(new ApiError('x', 404));
    expect(await setFollowAction({}, form('yes'))).toEqual({ error: 'gone' });
  });
});
