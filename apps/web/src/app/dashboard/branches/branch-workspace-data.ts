import 'server-only';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import type { CashierAccountDto } from '@/lib/cashier-accounts-types';

const PAGE = 100;
const MAX_PAGES = 5;

export async function loadBranchDirectory(businessId: string) {
  const rows = new Map<string, BranchDto>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await apiFetch<BranchDto[]>(`/branches?limit=${PAGE}&offset=${page * PAGE}`, {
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

export async function loadBranchAssignments(
  businessId: string,
  branch: BranchDto & BranchAudit,
  permissions: ReadonlySet<string>,
) {
  // Both existing endpoints remain business-wide and permission-gated. Never project the raw
  // team payload, business codes or emails into a branch card or into a client component.
  const [team, cashiers] = await Promise.all([
    permissions.has('team:view')
      ? apiFetch<Team>('/team', { businessId, cache: 'no-store' }).catch(() => null)
      : null,
    permissions.has('cashier:manage')
      ? apiFetch<CashierAccountDto[]>('/cashier-accounts', { businessId, cache: 'no-store' }).catch(() => null)
      : null,
  ]);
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
