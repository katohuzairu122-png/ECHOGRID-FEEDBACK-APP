import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { loadAssignedBranchDirectory, loadBranchActivity, loadBranchAssignments, loadBranchDirectory, loadDirectoryAssignments, toDirectoryCard } from './branch-workspace-data';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api-client', async () => ({ apiFetch: vi.fn(), ApiError: (await import('@/lib/api-error')).ApiError }));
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

  it('scoped management reads only each discovered authorized branch with its exact selector', async () => {
    api.mockImplementation(async (path, opts) => {
      if (path.endsWith('/action-contexts')) return [{ branchId: 'branch-a' }, { branchId: 'branch-b' }, { branchId: 'branch-a' }];
      if (path === '/businesses/me') return { permissions: opts?.branchId === 'branch-a' ? ['branches:view', 'branches:manage'] : ['loyalty:serve', 'branches:view'] };
      if (path === '/branches/branch-a') return branch;
      throw new Error('unscoped call');
    });
    expect(await loadAssignedBranchDirectory('business-a')).toEqual({ complete: true, managed: true, branches: [branch] });
    expect(api).toHaveBeenCalledWith('/branches/branch-a', { businessId: 'business-a', branchId: 'branch-a', cache: 'no-store' });
    expect(api).not.toHaveBeenCalledWith('/branches/branch-b', expect.anything());
  });

  it('projects only same-tenant history with explicit matching branch attribution', async () => {
    const item = { correlationId: 'event', timestamp: '2026-12-01', businessId: 'business-a', branchId: 'branch-a', action: 'purchase', outcome: 'success' };
    api.mockResolvedValueOnce({ items: [item, { ...item, branchId: null }, { ...item, businessId: 'business-b' }] });
    expect(await loadBranchActivity('business-a', 'branch-a')).toEqual([item]);
    expect(api).toHaveBeenCalledWith('/cashier-activity?branchId=branch-a&limit=8', { businessId: 'business-a', branchId: 'branch-a', cache: 'no-store' });
  });

  it('loads card assignment sources once and omits internal audit identities from client props', async () => {
    const raw = { ...branch, createdBy: 'hidden-actor-id', updatedBy: 'other-hidden-id' };
    const other = { ...branch, id: 'branch-b' };
    api.mockResolvedValueOnce({ members: [{ userId: 'hidden-actor-id', userFullName: 'Creator', roleName: 'Manager', branchId: 'branch-a' }] });
    api.mockResolvedValueOnce([]);
    const data = await loadDirectoryAssignments('business-a', [raw, other], new Set(['team:view', 'cashier:manage']));
    expect(data['branch-a']).toMatchObject({ creator: 'Creator', managers: ['Creator'], people: 1, cashiers: 0 });
    expect(data['branch-b']).toMatchObject({ creator: null, managers: [], people: 0, cashiers: 0 });
    expect(api).toHaveBeenCalledTimes(2);
    expect(toDirectoryCard(raw)).toEqual(branch);
    expect(JSON.stringify(data)).not.toContain('hidden-actor-id');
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
