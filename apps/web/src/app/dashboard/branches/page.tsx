import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { ApiError } from '@/lib/api-client';
import { classifyWorkspace } from '@/lib/workspace-access';
import { CASHIER_HOME } from '@/lib/workspace-guard';
import { classifyReadFailure } from '@/lib/read-failure';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import Link from 'next/link';
import { Button, buttonVariants } from '@/components/ui';
import { BranchFormDialog } from './branch-form-dialog';
import { BranchDirectory } from './branch-directory';
import { loadAssignedBranchDirectory, loadBranchDirectory, loadDirectoryAssignments, loadWorkspacePermissions, toDirectoryCard } from './branch-workspace-data';

export default async function BranchesPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const t = await getTranslations('branches.workspace');
  const tNav = await getTranslations('loyalty.staff.subnav');
  let permissions: ReadonlySet<string> = new Set();
  let assignedOnly = false;
  let data: Awaited<ReturnType<typeof loadBranchDirectory>>;
  try {
    try {
      permissions = await loadWorkspacePermissions(business.id);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'BRANCH_CONTEXT_REQUIRED') throw error;
      assignedOnly = true;
    }
    if (assignedOnly) {
      const assigned = await loadAssignedBranchDirectory(business.id);
      if (!assigned.managed && assigned.complete) return <RestrictedPanel variant="forbidden" />;
      data = assigned;
    } else {
      data = permissions.has('branches:view') && classifyWorkspace({ known: true, permissions }) === 'management'
        ? await loadBranchDirectory(business.id) : { branches: [], complete: true };
    }
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    return <RestrictedPanel variant={failure === 'forbidden' ? 'forbidden' : 'unavailable'} />;
  }
  if (!assignedOnly) {
    if (classifyWorkspace({ known: true, permissions }) === 'cashier') redirect(CASHIER_HOME);
    if (!permissions.has('branches:view')) return <RestrictedPanel variant="forbidden" />;
  }
  const canManage = !assignedOnly && permissions.has('branches:manage');
  const assignments = !assignedOnly && data.branches.length > 0
    ? await loadDirectoryAssignments(business.id, data.branches, permissions)
    : {};

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
        <div className="min-w-0">
          <p data-business-eyebrow="" className="text-sm font-medium text-neutral-600"><bdi>{business.name}</bdi></p>
          <h1 className="mt-1 text-2xl font-semibold text-neutral-900">{t('title')}</h1>
          <p className="mt-1 text-sm text-neutral-600">{t('subtitle')}</p>
        </div>
        {!assignedOnly && permissions.has('cashier:manage') && <Link href="/dashboard/branches/cashiers" className={buttonVariants({ variant: 'outline' })}>{tNav('cashiers')}</Link>}
        {canManage && <BranchFormDialog professional canManageCashiers={permissions.has('cashier:manage')} trigger={<Button type="button">{t('create')}</Button>} />}
      </header>
      {assignedOnly && <p className="text-sm text-neutral-600">{t('assignedOnly')}</p>}
      <BranchDirectory complete={data.complete} branches={data.branches.map(toDirectoryCard)} assignments={assignments} businessName={business.name} canManage={canManage} canSeeAnalytics={permissions.has('analytics:view')} canManageCashiers={!assignedOnly && permissions.has('cashier:manage')} />
    </div>
  );
}
