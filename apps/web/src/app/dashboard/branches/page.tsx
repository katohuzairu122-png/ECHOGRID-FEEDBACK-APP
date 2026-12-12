import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { classifyReadFailure } from '@/lib/read-failure';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { Button } from '@/components/ui';
import { BranchFormDialog } from './branch-form-dialog';
import { BranchDirectory } from './branch-directory';
import { loadBranchDirectory } from './branch-workspace-data';

export default async function BranchesPage() {
  const blocked = await managementGate();
  if (blocked) return blocked;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, access] = await Promise.all([getTranslations('branches.workspace'), getMyAccess()]);
  if (!access.permissions.has('branches:view')) return <RestrictedPanel variant="forbidden" />;

  let data: Awaited<ReturnType<typeof loadBranchDirectory>>;
  try {
    data = await loadBranchDirectory(business.id);
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    return <RestrictedPanel variant={failure === 'forbidden' ? 'forbidden' : 'unavailable'} />;
  }
  const canManage = access.permissions.has('branches:manage');

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
        <div className="min-w-0">
          <p className="text-sm font-medium text-neutral-600"><bdi>{business.name}</bdi></p>
          <h1 className="mt-1 text-2xl font-semibold text-neutral-900">{t('title')}</h1>
          <p className="mt-1 text-sm text-neutral-600">{t('subtitle')}</p>
        </div>
        {canManage && <BranchFormDialog professional canManageCashiers={access.permissions.has('cashier:manage')} trigger={<Button type="button">{t('create')}</Button>} />}
      </header>
      <BranchDirectory {...data} businessName={business.name} canManage={canManage} canSeeAnalytics={access.permissions.has('analytics:view')} />
    </div>
  );
}
