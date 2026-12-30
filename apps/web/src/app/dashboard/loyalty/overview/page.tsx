import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { canConfigureProgramme, canReversePurchase, getMyAccess } from '@/lib/permissions';
import { apiFetch } from '@/lib/api-client';
import { isImpersonating } from '@/lib/session';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { MetricPanel } from '@/components/ds/metric-panel';
import { figureOf, StateNotice } from '@/components/ds/state';
import { Badge, buttonVariants } from '@/components/ui';
import { OverviewPanel, WorkspaceState } from '@/components/workspace/overview-components';
import styles from '@/components/workspace/workspace.module.css';
import { LoyaltySubnav } from '../loyalty-subnav';
import { loadBusinessActivationGuide } from '../business-activation-guide';

type Business = NonNullable<Awaited<ReturnType<typeof getActiveBusiness>>>;
type Summary = {
  activeMembers: number; activeCards: number; rewardsIssued: number; redemptions: number;
  recent: { kind: 'purchase' | 'checkin' | 'rewardIssued' | 'rewardRedeemed'; at: string }[];
};

async function ProgrammeSummary({ business }: { business: Business }) {
  const [t, labels, format, overview] = await Promise.all([
    getTranslations('loyalty.programmes'), getTranslations('loyalty.staff.overview'), getFormatter(),
    apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id, cache: 'no-store' }).catch(() => null),
  ]);
  const active = overview?.programmes.find((p) => p.status === 'active');
  return (
    <>
      <section aria-labelledby="active-programme-heading" data-testid="loyalty-active-programme"
        className="min-w-0 rounded-[var(--ds-radius)] border border-brand-500/50 bg-brand-500/10 p-[var(--ds-card-pad)]">
        <h2 id="active-programme-heading" className="text-[length:var(--ds-text-secondary)] font-medium opacity-80">{labels('activeProgramme')}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="min-w-0 break-words text-lg font-semibold">{!overview ? labels('unavailable') : active ? t(`types.${active.type}.name`) : t('none.title')}</p>
          {active && <Badge variant="brand">{t('status.active')}</Badge>}
        </div>
        {active?.activatedAt && <p className="mt-1 text-[length:var(--ds-text-secondary)]">{t('active.since')}: <time dateTime={active.activatedAt}>{format.dateTime(new Date(active.activatedAt), { dateStyle: 'medium' })}</time></p>}
        <Link href="/dashboard/loyalty/programme" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-2 min-h-[var(--ds-control)]' })} prefetch={false}>
          {labels('manageProgramme')}
        </Link>
      </section>
      {overview ? <Suspense fallback={null}><ActivationGuide business={business} overview={overview} /></Suspense> : null}
    </>
  );
}

async function ActivationGuide({ business, overview }: { business: Business; overview: ProgrammesOverviewDto }) {
  return loadBusinessActivationGuide(business, overview);
}

async function DashboardSummary({ businessId, configure, reverse }: { businessId: string; configure: boolean; reverse: boolean }) {
  const [t, subnav, activity, format, data] = await Promise.all([
    getTranslations('loyalty.staff.overview'), getTranslations('loyalty.staff.subnav'),
    getTranslations('loyalty.customer.qrActivity'), getFormatter(),
    apiFetch<Summary>('/loyalty/overview-summary', { businessId, cache: 'no-store' }).catch(() => null),
  ]);
  const stateLabels = { unavailable: t('unavailable') };
  const items = [
    { key: 'members', label: t('activeMembers'), figure: figureOf(data?.activeMembers), href: '/dashboard/loyalty/accounts' },
    { key: 'cards', label: t('activeCards'), figure: figureOf(data?.activeCards), href: '/dashboard/loyalty/accounts' },
    { key: 'issued', label: t('rewardsIssued'), figure: figureOf(data?.rewardsIssued), ...(configure ? { href: '/dashboard/loyalty/rewards' } : {}) },
    { key: 'redeemed', label: t('redemptions'), figure: figureOf(data?.redemptions), ...(configure ? { href: '/dashboard/loyalty/rewards' } : {}) },
  ];
  const labels = { purchase: activity('purchaseRecorded'), checkin: t('checkin'), rewardIssued: activity('earned'), rewardRedeemed: activity('handedOver') };
  return (
    <>
      <MetricPanel id="loyalty-metrics" title={t('performance')} items={items} stateLabels={stateLabels} note={t('countsNote')} prefetch={false} columns={4} />
      <OverviewPanel title={t('recentActivity')} {...(reverse ? { href: '/dashboard/loyalty/purchases', linkLabel: subnav('purchases') } : {})}>
        {!data ? <WorkspaceState>{t('unavailable')}</WorkspaceState> : data.recent.length === 0 ? <WorkspaceState>{activity('empty')}</WorkspaceState> : (
          <ul className={styles.rows} data-testid="loyalty-recent-activity">
            {data.recent.map((event, index) => (
              <li key={`${event.at}:${event.kind}:${index}`}>
                <p>{labels[event.kind]}</p>
                <time className={styles.muted} dateTime={event.at}>{format.dateTime(new Date(event.at), 'short')}</time>
              </li>
            ))}
          </ul>
        )}
      </OverviewPanel>
    </>
  );
}

/** Both the primary Loyalty tab and the legacy overview address render this page directly. No programme-state redirect waterfall.
 * The shared application shell paints first; independent authorized data reads stream in parallel behind separate boundaries.
 */
export default async function LoyaltyOverviewPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('loyalty:accounts:view')) return <RestrictedPanel variant="forbidden" />;
  const [t, common, impersonating] = await Promise.all([
    getTranslations('loyalty.staff.subnav'), getTranslations('common.workspace'), isImpersonating(),
  ]);
  const configure = canConfigureProgramme(access);
  const loading = <StateNotice kind="loading" className="min-h-[var(--ds-control)]"><span aria-busy="true">{common('loading')}</span></StateNotice>;
  return (
    <section className="flex min-w-0 flex-col gap-[var(--ds-gap)]" data-testid="loyalty-overview">
      <h1 className="text-[length:var(--ds-h1)] font-semibold">{t('sectionOverview')}</h1>
      {impersonating ? <LoyaltySubnav /> : null}
      {configure ? <Suspense fallback={loading}><ProgrammeSummary business={business} /></Suspense> : null}
      <Suspense fallback={loading}><DashboardSummary businessId={business.id} configure={configure} reverse={canReversePurchase(access)} /></Suspense>
    </section>
  );
}
