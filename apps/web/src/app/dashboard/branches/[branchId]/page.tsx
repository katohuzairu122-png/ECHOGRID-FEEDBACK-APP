import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch, ApiError } from '@/lib/api-client';
import { classifyWorkspace } from '@/lib/workspace-access';
import { resolvePeriod, type LoyaltyAnalyticsDto } from '@/lib/loyalty-analytics';
import { CASHIER_HOME } from '@/lib/workspace-guard';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { Button, buttonVariants, Card, CardContent, CardHeader } from '@/components/ui';
import { BranchFormDialog } from '../branch-form-dialog';
import { BranchStatusControl } from '../branch-status-control';
import { branchLocation, branchStatusClass } from '../branch-location';
import { loadBranchActivity, loadBranchAdministration, loadBranchAssignments, loadWorkspacePermissions } from '../branch-workspace-data';
import { DeleteBranchButton } from '../delete-branch-button';
import { QrCodeDialog } from '../qr-code-dialog';
import { AccessDetails } from '../access-details';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BranchWorkspace({ params, searchParams }: {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, format, cashierT, { branchId }, { period }] = await Promise.all([
    getTranslations('branches.workspace'), getFormatter(), getTranslations('cashier.dashboard.activity'), params, searchParams,
  ]);
  if (!ID.test(branchId)) notFound();

  let permissions: ReadonlySet<string>;
  try {
    permissions = await loadWorkspacePermissions(business.id, branchId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/login');
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    return <RestrictedPanel variant="unavailable" />;
  }
  if (classifyWorkspace({ known: true, permissions }) === 'cashier') redirect(CASHIER_HOME);
  if (!permissions.has('branches:view')) notFound();

  let branch: BranchDto & { createdBy?: string | null };
  try {
    branch = await apiFetch<typeof branch>(`/branches/${encodeURIComponent(branchId)}`, { businessId: business.id, branchId, cache: 'no-store' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect('/login');
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) notFound();
    return <RestrictedPanel variant="unavailable" />;
  }
  if (branch.businessId !== business.id || branch.id !== branchId) notFound();

  const canManage = permissions.has('branches:manage');
  const canSeeTeam = permissions.has('team:view');
  const canManageCashiers = permissions.has('cashier:manage');
  const canSeePerformance = permissions.has('analytics:view');
  const canSeeActivity = permissions.has('audit:view') || permissions.has('loyalty:accounts:view');
  const reportingPeriod = period === '1' || period === '7' ? period : '30';
  const now = new Date();
  const date = resolvePeriod(undefined, undefined, now, branch.timezone);
  const fromDay = new Date(Date.parse(date.toDay + 'T00:00:00Z') - (Number(reportingPeriod) - 1) * 86_400_000).toISOString().slice(0, 10);
  const query = new URLSearchParams({ branchId: branch.id, fromDate: fromDay, toDate: date.toDay });
  const [assignments, analytics, activity, administration] = await Promise.all([
    loadBranchAssignments(business.id, branch, permissions),
    canSeePerformance
      ? apiFetch<LoyaltyAnalyticsDto>(`/loyalty-analytics/summary?${query}`, { businessId: business.id, branchId, cache: 'no-store' }).catch(() => null)
      : null,
    canSeeActivity ? loadBranchActivity(business.id, branchId) : null,
    permissions.has('audit:view') ? loadBranchAdministration(business.id, branchId) : null,
  ]);
  // Do not display fallbacks or business totals as branch performance.
  const performance = analytics?.scope === 'branch' ? analytics.verified : null;
  const href = `/dashboard/branches/${encodeURIComponent(branch.id)}`;
  const formatDate = (iso: string) => {
    const value = new Date(iso);
    if (Number.isNaN(value.valueOf())) return t('notRecorded');
    try { return format.dateTime(value, { dateStyle: 'medium', timeZone: branch.timezone }); }
    catch { return format.dateTime(value, { dateStyle: 'medium', timeZone: 'UTC' }); }
  };
  const recordedLocation = branch.latitude !== null && branch.longitude !== null &&
    Number.isFinite(branch.latitude) && Number.isFinite(branch.longitude)
    ? `${branch.latitude},${branch.longitude}`
    : null;
  const renderDay = (day: string) => format.dateTime(new Date(day + 'T00:00:00Z'), { dateStyle: 'medium', timeZone: 'UTC' });
  const number = (n: number | null) => n === null ? t('unavailable') : format.number(n);
  const row = (label: string, value: ReactNode) => <div><dt className="text-sm font-medium text-neutral-900">{label}</dt><dd className="mt-1 break-words text-sm text-neutral-600">{value}</dd></div>;
  const sections = ['overview', 'team', ...(canSeePerformance ? (['performance'] as const) : []), 'codes', ...(canSeeActivity ? (['activity'] as const) : []), ...(canManage ? (['settings'] as const) : [])] as const;

  return <div className="flex flex-col gap-5">
    <Link href="/dashboard/branches" className="w-fit text-sm font-semibold text-brand-700 hover:underline">{t('back')}</Link>
    <header className="rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
      <p data-business-eyebrow="" className="text-sm font-medium text-neutral-600"><bdi>{business.name}</bdi></p>
      <div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="break-words text-2xl font-semibold text-neutral-900"><bdi>{branch.name}</bdi></h1><span className={branchStatusClass(branch.status)}>{t(`status.${branch.status}`)}</span></div>
      <p className="mt-2 break-all font-mono text-sm text-neutral-600"><bdi>/{branch.slug}</bdi></p>
    </header>
    <nav aria-label={t('sections')} className="flex flex-wrap gap-2">{sections.map((section) => <a href={`#${section}`} key={section} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{t(section)}</a>)}</nav>

    <Card id="overview" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('overview')}</h2><p className="text-sm text-neutral-600">{t('statusHint')}</p></CardHeader>
      <CardContent><dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {row(t('location'), <><bdi>{branchLocation(branch) || t('notConfigured')}</bdi>{recordedLocation && <a className="mt-1 block text-brand-700 underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(recordedLocation)}`} target="_blank" rel="noreferrer">{t('directions')}</a>}</>)}
        {row(t('timezone'), <bdi>{branch.timezone}</bdi>)}
        {row(t('statusLabel'), t(`status.${branch.status}`))}
        {row(t('created'), formatDate(branch.createdAt))}
        {row(t('updated'), formatDate(branch.updatedAt))}
        {row(t('creator'), assignments.creator ? <bdi>{assignments.creator}</bdi> : t(assignments.creatorRecorded ? 'unavailable' : 'notRecorded'))}
      </dl></CardContent>
    </Card>

    <Card id="team" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('team')}</h2><p className="text-sm text-neutral-600">{t('teamHint')}</p></CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          {row(t('managers'), assignments.managers === null ? t('unavailable') : assignments.managers.length > 0 ? <ul>{assignments.managers.map((name, index) => <li key={index}><bdi>{name}</bdi></li>)}</ul> : t('notAssigned'))}
          {row(t('people'), number(assignments.people))}
          {row(t('cashiers'), number(assignments.cashiers))}
        </dl>
        <div className="flex flex-wrap gap-2">
          {canSeeTeam && assignments.people !== null && <Link href={`/dashboard/settings/team?branch=${encodeURIComponent(branch.id)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{t('manageTeam')}</Link>}
          {canManageCashiers && assignments.cashiers !== null && <Link href={`/dashboard/branches/cashiers?branch=${encodeURIComponent(branch.id)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{t('manageCashiers')}</Link>}
        </div>
        {canManageCashiers && <AccessDetails branchId={branch.id} />}
      </CardContent>
    </Card>

    {canSeePerformance && <Card id="performance" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('performance')}</h2><p className="text-sm text-neutral-600">{t('performanceHint')}</p></CardHeader>
      <CardContent className="space-y-3">
        <nav aria-label={t('period')} className="flex flex-wrap gap-2">{(['1', '7', '30'] as const).map((p) => <Link key={p} aria-current={reportingPeriod === p ? 'page' : undefined} href={`${href}?period=${p}#performance`} className={buttonVariants({ variant: reportingPeriod === p ? 'primary' : 'outline', size: 'sm' })}>{t(`periods.${p}`)}</Link>)}</nav>
        <p className="text-xs text-neutral-600">{t('periodRange', { from: renderDay(fromDay), to: renderDay(date.toDay), timezone: branch.timezone })}</p>
        {performance ? <dl className="grid gap-4 sm:grid-cols-2">
          {row(t('confirmedPurchases'), number(performance.confirmedPurchases))}
          {row(t('confirmedCustomers'), number(performance.confirmedCustomers))}
        </dl> : <p role="status" className="text-sm text-neutral-600">{t('performanceUnavailable')}</p>}
        <Link href={`/dashboard/analytics?branchId=${encodeURIComponent(branch.id)}`} className="text-sm font-medium text-brand-700 hover:underline">{t('analytics')}</Link>
      </CardContent>
    </Card>}

    <Card id="codes" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('codes')}</h2><p className="text-sm text-neutral-600">{t('qrHint')}</p></CardHeader>
      <CardContent><QrCodeDialog branchId={branch.id} branchName={branch.name} businessName={business.name} canRegenerate={canManage} trigger={<Button type="button" variant="outline">{t('qr')}</Button>} /></CardContent>
    </Card>

    {canSeeActivity && <Card id="activity" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('activity')}</h2><p className="text-sm text-neutral-600">{t('activityHint')}</p></CardHeader>
      <CardContent className="space-y-3">
        {activity === null ? <p role="status" className="text-sm text-neutral-600">{t('unavailable')}</p> : activity.length === 0 ? <p className="text-sm text-neutral-600">{t('noActivity')}</p> : (
          <ul className="divide-y divide-neutral-200">{activity.map((item) => {
            const key = `actions.${item.action.replaceAll('.', '_')}`;
            return <li key={item.correlationId} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{cashierT.has(key) ? cashierT(key) : t('recordedEvent')} · {cashierT(`outcome.${item.outcome}`)}</span><time dateTime={item.timestamp}>{formatDate(item.timestamp)}</time></li>;
          })}</ul>
        )}
        {permissions.has('audit:view') && <section className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-semibold">{t('administration')}</h3>
          {administration === null ? <p className="text-sm text-neutral-600">{t('unavailable')}</p> : administration.length === 0 ? <p className="text-sm text-neutral-600">{t('noAdministration')}</p> : (
            <ul className="divide-y divide-neutral-200">{administration.map((item) => {
              const key = item.action === 'branch.created' ? 'created' : item.action === 'branch.updated' ? 'updated' : item.action === 'qr_code.regenerated' ? 'qrRegenerated' : 'recordedEvent';
              return <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{t(key)}</span><time dateTime={item.timestamp}>{formatDate(item.timestamp)}</time></li>;
            })}</ul>
          )}
        </section>}
        {activity !== null && <Link href={`/dashboard/branches/cashiers/activity?branchId=${encodeURIComponent(branch.id)}`} className="text-sm font-medium text-brand-700 hover:underline">{t('fullActivity')}</Link>}
      </CardContent>
    </Card>}

    {canManage && <Card id="settings" className="scroll-mt-24 shadow-none">
      <CardHeader><h2 className="text-lg font-semibold">{t('settings')}</h2></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div><BranchFormDialog branch={branch} trigger={<Button type="button" variant="outline">{t('edit')}</Button>} /></div>
        <BranchStatusControl branchId={branch.id} status={branch.status} />
        <div className="border-t border-neutral-200 pt-4"><p className="text-sm font-medium text-danger">{t('destructive')}</p><p className="mb-2 text-sm text-neutral-600">{t('deleteHint')}</p><DeleteBranchButton branchId={branch.id} branchName={branch.name} returnToDirectory /></div>
      </CardContent>
    </Card>}
  </div>;
}
