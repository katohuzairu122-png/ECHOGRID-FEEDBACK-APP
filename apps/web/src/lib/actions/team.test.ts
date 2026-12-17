import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock('@/lib/api-client', async () => {
  const { ApiError } = await import('@/lib/api-error');
  return { apiFetch: (...a: unknown[]) => apiFetch(...a), ApiError };
});
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'biz-1' }) }));

import { ApiError } from '@/lib/api-error';
import { updateTeamAccessAction } from './team';

const form = () => { const f = new FormData(); f.set('roleId', 'role-1'); f.set('branchId', ''); return f; };
const refusal = (status: number, code: string) => new ApiError('refused', status, code);

describe('updateTeamAccessAction (TEAM-FIX-01)', () => {
  beforeEach(() => apiFetch.mockReset());

  it('sends the role and branch for the active business and reports no error', async () => {
    apiFetch.mockResolvedValueOnce({});
    expect(await updateTeamAccessAction('g1', {}, form())).toEqual({});
    const [path, opts] = apiFetch.mock.calls[0]!;
    expect(path).toBe('/team/members/g1');
    expect(opts).toMatchObject({ method: 'PATCH', businessId: 'biz-1' });
    expect(JSON.parse(opts.body)).toEqual({ roleId: 'role-1', branchId: null });
  });

  it.each([
    [409, 'TEAM_GRANT_EXISTS', 'conflict'],
    [409, 'LAST_OWNER', 'conflict'],
    [403, 'OWNER_ROLE_RESTRICTED', 'notAllowed'],
    [404, 'TEAM_GRANT_NOT_FOUND', 'notFound'],
    [422, 'VALIDATION_ERROR', 'invalid'],
    [500, 'INTERNAL', 'failed'],
  ])('%s %s is returned as the "%s" state instead of throwing to the error page', async (status, code, error) => {
    apiFetch.mockRejectedValueOnce(refusal(status, code));
    expect(await updateTeamAccessAction('g1', {}, form())).toEqual({ error });
  });

  it('an unexpected failure is also returned as a state', async () => {
    apiFetch.mockRejectedValueOnce(new Error('network'));
    expect(await updateTeamAccessAction('g1', {}, form())).toEqual({ error: 'failed' });
  });
});
