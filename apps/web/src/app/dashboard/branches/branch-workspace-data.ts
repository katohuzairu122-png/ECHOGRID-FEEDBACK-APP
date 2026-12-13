import 'server-only';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { classifyWorkspace } from '@/lib/workspace-access';
import type { CashierAccountDto } from '@/lib/cashier-accounts-types';

const PAGE = 100;
const MAX_PAGES = 5;

export async function loadBranchDirectory(businessId: string) {
  const rows = new Map<string, BranchRecord>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await apiFetch<BranchRecord[]>(`/branches?limit=${PAGE}&offset=${page * PAGE}`, {
      businessId,
      cache: 'no-store',
    });
    for (const branch of batch) {
      if (branch.businessId === businessId) rows.set(branch.id, branch);
    }
    if (batch.length < PAGE) return { branches: [...rows.values()], complete: true };
  }
  return { branches: [...rows.values()], complete: false };
}

type TeamGrant = { userId: string; userFullName: string; roleName: string; branchId: string | null };
type Team = { members: TeamGrant[] };
type BranchAudit = { createdBy?: string | null };
type BranchRecord = BranchDto & BranchAudit;

async function loadAssignmentSources(businessId: string, permissions: ReadonlySet<string>) {
  // The existing endpoints remain business-wide and permission-gated. Never serialize their
  // raw responses, account credentials or emails into a directory or detail Client Component.
  const [team, cashiers] = await Promise.all([
    permissions.has('team:view')
      ? apiFetch<Team>('/team', { businessId, cache: 'no-store' }).catch(() => null)
      : null,
    permissions.has('cashier:manage')
      ? apiFetch<CashierAccountDto[]>('/cashier-accounts', { businessId, cache: 'no-store' }).catch(() => null)
      : null,
  ]);
  return { team, cashiers };
}

function projectAssignments(branch: BranchRecord, { team, cashiers }: Awaited<ReturnType<typeof loadAssignmentSources>>) {
  const assigned = team?.members.filter((grant) => grant.branchId === branch.id);
  return {
    managers: assigned
      ? [...new Map(assigned.filter((grant) => grant.roleName === 'Manager').map((grant) => [grant.userId, grant.userFullName])).values()]
      : null,
    people: assigned ? new Set(assigned.map((grant) => grant.userId)).size : null,
    creator: branch.createdBy ? team?.members.find((grant) => grant.userId === branch.createdBy)?.userFullName ?? null : null,
    creatorRecorded: Boolean(branch.createdBy),
    cashiers: cashiers ? cashiers.filter((account) => account.status === 'active' && !account.locked && account.branches.some((assignment) => assignment.id === branch.id)).length : null,
  };
}

export async function loadBranchAssignments(businessId: string, branch: BranchRecord, permissions: ReadonlySet<string>) {
  return projectAssignments(branch, await loadAssignmentSources(businessId, permissions));
}

export async function loadDirectoryAssignments(businessId: string, branches: BranchRecord[], permissions: ReadonlySet<string>) {
  const sources = await loadAssignmentSources(businessId, permissions);
  return Object.fromEntries(branches.map((branch) => [branch.id, projectAssignments(branch, sources)]));
}

// The Branch API currently returns audit columns in addition to BranchDto. Keep a strictly
// selected presentation payload at the React Server Component boundary, even if that API grows.
export function toDirectoryCard(branch: BranchDto): BranchDto {
  const { id, businessId, name, slug, addressLine1, addressLine2, city, stateProvince, postalCode, countryCode,
    timezone, latitude, longitude, status, createdAt, updatedAt } = branch;
  return { id, businessId, name, slug, addressLine1, addressLine2, city, stateProvince, postalCode, countryCode,
    timezone, latitude, longitude, status, createdAt, updatedAt };
}

/**
 * Existing context discovery only. Branch-only staff never call GET /branches to list the
 * tenant and every individual read validates the exact branch selector again.
 */
export async function loadAssignedBranchDirectory(businessId: string) {
  const contexts = await apiFetch<Array<{ branchId: string | null }>>(`/businesses/${encodeURIComponent(businessId)}/action-contexts`, { cache: 'no-store' });
  const ids = [...new Set(contexts.flatMap((c) => c.branchId ? [c.branchId] : []))];
  const branches: BranchDto[] = [];
  let complete = ids.length <= 50;
  let managed = false;
  for (let offset = 0; offset < Math.min(ids.length, 50); offset += 8) {
    await Promise.all(ids.slice(offset, Math.min(offset + 8, 50)).map(async (branchId) => {
      try {
        const permissions = await loadWorkspacePermissions(businessId, branchId);
        if (classifyWorkspace({ known: true, permissions }) !== 'management' || !permissions.has('branches:view')) return;
        managed = true;
        const branch = await apiFetch<BranchDto>(`/branches/${encodeURIComponent(branchId)}`, { businessId, branchId, cache: 'no-store' });
        if (branch.id === branchId && branch.businessId === businessId) branches.push(branch);
        else complete = false;
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 403 && error.status !== 404)) complete = false;
      }
    }));
  }
  return { branches, complete, managed };
}

export async function loadWorkspacePermissions(businessId: string, branchId?: string) {
  const scope = await apiFetch<{ permissions: string[] }>('/businesses/me', {
    businessId, ...(branchId ? { branchId } : {}), cache: 'no-store',
  });
  return new Set(scope.permissions);
}

type BranchActivity = { correlationId: string; timestamp: string; businessId: string; branchId: string | null; action: string; outcome: 'success' | 'failure' };

export async function loadBranchActivity(businessId: string, branchId: string) {
  const params = new URLSearchParams({ branchId, limit: '8' });
  const response = await apiFetch<{ items: BranchActivity[] }>(`/cashier-activity?${params}`, {
    businessId, branchId, cache: 'no-store',
  }).catch(() => null);
  return response?.items.filter((item) => item.businessId === businessId && item.branchId === branchId) ?? null;
}

export async function loadBranchAdministration(businessId: string, branchId: string) {
  return apiFetch<Array<{ id: string; action: string; timestamp: string }>>(
    `/branches/${encodeURIComponent(branchId)}/administration-history`,
    { businessId, branchId, cache: 'no-store' },
  ).catch(() => null);
}
