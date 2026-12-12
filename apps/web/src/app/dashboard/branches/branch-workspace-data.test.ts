import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { loadBranchAssignments, loadBranchDirectory } from './branch-workspace-data';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
const api = vi.mocked(apiFetch);
const branch = {
  id: 'branch-a', businessId: 'business-a', name: 'North', slug: 'north', status: 'active',
  addressLine1: 'High Street', addressLine2: null, city: 'Kampala', stateProvince: null, postalCode: null,
  countryCode: 'UG', timezone: 'Africa/Kampala', latitude: null, longitude: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
} satisfies BranchDto;

beforeEach(() => { api.mockReset(); });

describe('branch workspace scope and authoritative projections', () => {
  it('does not leak out-of-tenant rows and uses the existing tenant list', async () => {
    api.mockResolvedValueOnce([branch, { ...branch, id: 'other', businessId: 'unrelated' }]);
    expect(await loadBranchDirectory('business-a')).toEqual({ complete: true, branches: [branch] });
    expect(api).toHaveBeenCalledWith('/branches?limit=100&offset=0', { businessId: 'business-a', cache: 'no-store' });
  });

  it('states totals are incomplete when the branch listing bound is reached', async () => {
    api.mockImplementation(async () => Array.from({ length: 100 }, (_, i) => ({ ...branch, id: String(i) })));
    const got = await loadBranchDirectory('business-a');
    expect(got.complete).toBe(false);
    expect(api).toHaveBeenCalledTimes(5);
  });

  it('does not fetch restricted team or cashier data and never fabricates an historical creator', async () => {
    expect(await loadBranchAssignments('business-a', branch, new Set())).toEqual({
      managers: null, people: null, creator: null, creatorRecorded: false, cashiers: null,
    });
    expect(api).not.toHaveBeenCalled();
  });

  it('uses only explicit branch grants and active unlocked cashier assignments', async () => {
    api.mockResolvedValueOnce({ members: [
      { userId: 'owner', userFullName: 'Owner', roleName: 'Owner', branchId: null },
      { userId: 'elsewhere', userFullName: 'Unrelated manager', roleName: 'Manager', branchId: 'branch-b' },
      { userId: 'manager', userFullName: 'Assigned manager', roleName: 'Manager', branchId: 'branch-a' },
      { userId: 'manager', userFullName: 'Assigned manager', roleName: 'Staff', branchId: 'branch-a' },
    ] }).mockResolvedValueOnce([
      { id: 'one', status: 'active', locked: false, branches: [{ id: 'branch-a' }] },
      { id: 'two', status: 'active', locked: true, branches: [{ id: 'branch-a' }] },
      { id: 'three', status: 'active', locked: false, branches: [{ id: 'branch-b' }] },
      { id: 'four', status: 'disabled', locked: false, branches: [{ id: 'branch-a' }] },
    ]);
    expect(await loadBranchAssignments('business-a', { ...branch, createdBy: 'owner' }, new Set(['team:view', 'cashier:manage']))).toEqual({
      managers: ['Assigned manager'], people: 1, creator: 'Owner', creatorRecorded: true, cashiers: 1,
    });
  });

  it('reports denied reads as unavailable instead of unassigned or zero', async () => {
    api.mockRejectedValue(new Error('not permitted for this branch grant'));
    const value = await loadBranchAssignments('business-a', { ...branch, createdBy: 'owner' }, new Set(['team:view', 'cashier:manage']));
    expect(value).toMatchObject({ managers: null, people: null, creator: null, creatorRecorded: true, cashiers: null });
  });
});
