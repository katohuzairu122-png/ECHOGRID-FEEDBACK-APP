import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { resolvePeriod, type AnalyticsBreakdown, type AnalyticsEstimate, type LoyaltyAnalyticsDto } from '@/lib/loyalty-analytics';
import { LoyaltySubnav } from '../loyalty-subnav';

/**
 * CONT-18: Loyalty > Analytics. Three clearly separate groups: VERIFIED (confirmed purchases only), ESTIMATE (projections, each with its assumption) and
 * ENGAGEMENT (scans and check-ins, never a sale). Nothing here is cached; no customer is identified.
 */
export default async function LoyaltyAnalyticsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const t = await getTranslations('loyalty.loyaltyAnalytics');
  const format = await getFormatter();
  const sp = await searchParams;
  const period = resolvePeriod(sp.from, sp.to, new Date(), business.defaultTimezone);
  const money = (text: string) => format.number(Number(text), { style: 'currency', currency: business.defaultCurrency });

  const shell = (body: React.ReactNode) => (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />
      {body}
    </div>
  );

  let data: LoyaltyAnalyticsDto;
  try {
    const q = new URLSearchParams({ fromDate: period.fromDay, toDate: period.toDay });
    data = await apiFetch<LoyaltyAnalyticsDto>(`/loyalty-analytics/summary?${q.toString()}`, { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    // The API answers 404 while LOYALTY_ANALYTICS_ENABLED is off: fail closed with an explicit "not available" state.
    if (error instanceof ApiError && error.status === 404) return shell(<p role="status" className="rounded-md border p-4 text-sm" data-testid="analytics-unavailable">{t('unavailable')}</p>);
    throw error;
  }

  const v = data.verified;
  const breakdown = (title: string, b: AnalyticsBreakdown, id: string) => (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-semibold">{title}</h3>
      {b.withheld ? <p role="status" className="text-sm text-neutral-600">{t('withheld')}</p> : b.cells.length === 0 ? <p className="text-sm text-neutral-600">{t('noData')}</p> : (
        <ul className="flex flex-col gap-1 text-sm">
          {b.cells.map((c) => <li key={c.key} className="flex justify-between gap-3 rounded-md border p-2"><span>{c.key}</span><span>{t('cell', { customers: c.customers, total: money(c.total) })}</span></li>)}
        </ul>
      )}
    </section>
  );
  const estimate = (key: 'averageConfirmedPerCustomer' | 'projectedPeriodConfirmedTotal', est: AnalyticsEstimate | null) => est ? (
    <div key={key} className="text-sm"><p className="text-neutral-500">{t(`estimate.${key}`)}</p><p className="text-lg font-semibold">≈ {money(est.value)}</p><p className="text-xs text-neutral-600">{est.assumption}</p></div>
  ) : <p key={key} className="text-sm text-neutral-500">{t(`estimate.${key}`)}: {t('notEnoughData')}</p>;

  return shell(
    <>
      <form method="get" className="flex flex-wrap items-end gap-3" data-testid="analytics-period">
        <label className="flex flex-col text-sm">{t('from')}<input type="date" name="from" defaultValue={period.fromDay} className="rounded-md border p-2" /></label>
        <label className="flex flex-col text-sm">{t('to')}<input type="date" name="to" defaultValue={period.toDay} className="rounded-md border p-2" /></label>
        <button type="submit" className="rounded-md border px-3 py-2 text-sm font-medium">{t('apply')}</button>
        <p className="w-full text-xs text-neutral-500">{t('periodNote', { timezone: data.period.timezone })}</p>
      </form>

      <section aria-labelledby="an-verified" className="flex flex-col gap-3 rounded-lg border p-4" data-testid="analytics-verified">
        <h2 id="an-verified" className="text-lg font-semibold">{t('verifiedTitle')} <span className="ms-2 rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium">{t('verifiedBadge')}</span></h2>
        <p className="text-sm text-neutral-600">{t('verifiedHelp')}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-neutral-500">{t('confirmedTotal')}</dt><dd className="text-lg font-semibold">{money(v.confirmedTotal)}</dd></div>
          <div><dt className="text-neutral-500">{t('confirmedPurchases')}</dt><dd className="text-lg font-semibold">{format.number(v.confirmedPurchases)}</dd></div>
          <div><dt className="text-neutral-500">{t('confirmedCustomers')}</dt><dd className="text-lg font-semibold">{format.number(v.confirmedCustomers)}</dd></div>
          <div><dt className="text-neutral-500">{t('excluded')}</dt><dd>{t('excludedLine', { refunded: v.excludedRefunded.purchases, reversed: v.excludedReversed.purchases })}</dd></div>
        </dl>
        {breakdown(t('byBranch'), data.byBranch, 'an-branch')}
        {breakdown(t('byChannel'), data.byChannel, 'an-channel')}
      </section>

      <section aria-labelledby="an-estimate" className="flex flex-col gap-3 rounded-lg border border-dashed p-4" data-testid="analytics-estimates">
        <h2 id="an-estimate" className="text-lg font-semibold">{t('estimateTitle')} <span className="ms-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium">{t('estimateBadge')}</span></h2>
        <p className="text-sm text-neutral-600">{t('estimateHelp')}</p>
        {estimate('averageConfirmedPerCustomer', data.estimates.averageConfirmedPerCustomer)}
        {estimate('projectedPeriodConfirmedTotal', data.estimates.projectedPeriodConfirmedTotal)}
      </section>

      <section aria-labelledby="an-engagement" className="flex flex-col gap-3 rounded-lg border p-4" data-testid="analytics-engagement">
        <h2 id="an-engagement" className="text-lg font-semibold">{t('engagementTitle')} <span className="ms-2 rounded bg-sky-100 px-2 py-0.5 text-xs font-medium">{t('engagementBadge')}</span></h2>
        <p className="text-sm text-neutral-600">{t('engagementHelp')}</p>
        {data.engagement ? (
          <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-neutral-500">{t('qrScans')}</dt><dd className="text-lg font-semibold">{data.engagement.qrScans === null ? <span className="text-sm font-normal text-neutral-500" data-testid="engagement-unavailable-qr">{t('metricUnavailable')}</span> : format.number(data.engagement.qrScans)}</dd></div><div><dt className="text-neutral-500">{t('checkIns')}</dt><dd className="text-lg font-semibold">{data.engagement.checkIns === null ? <span className="text-sm font-normal text-neutral-500">{t('metricUnavailable')}</span> : format.number(data.engagement.checkIns)}</dd></div></dl>
        ) : <p className="text-sm text-neutral-500" data-testid="analytics-no-engagement">{t('engagementNone')}</p>}
      </section>
    </>,
  );
}
