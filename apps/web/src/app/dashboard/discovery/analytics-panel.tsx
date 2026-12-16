import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { DISCOVERY_ANALYTICS_MODES, type DiscoveryAnalytics, type DiscoveryFigure } from '@/lib/discovery-view';

const RANGES = [7, 30, 90] as const;

/** R08: aggregate, privacy-thresholded discovery results. Counts of people, never names; a figure from too small a group is shown as hidden. */
export async function AnalyticsPanel({ analytics, advancedLocked, range }: { analytics: DiscoveryAnalytics; advancedLocked: boolean; range: number }) {
  const t = await getTranslations('common.discovery.business.analytics');
  const k = analytics.minimumGroupSize;
  const fig = (f: DiscoveryFigure, suffix = '') => (f.state === 'shown' ? `${f.value.toLocaleString()}${suffix}` : t('hidden', { k }));
  const row = (label: string, f: DiscoveryFigure, suffix?: string) => (
    <div key={label} className="flex min-w-0 items-baseline justify-between gap-4 border-b border-neutral-200 py-2">
      <dt className="min-w-0 break-words text-sm text-neutral-800">{label}</dt>
      <dd className={`shrink-0 text-sm font-semibold ${f.state === 'shown' ? 'text-neutral-900' : 'text-neutral-700'}`}>{fig(f, suffix)}</dd>
    </div>
  );
  const adv = analytics.advanced;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('intro', { k })}</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-4">
        <nav aria-label={t('range')} className="flex min-w-0 flex-wrap gap-2">
          {RANGES.map((d) => (
            <Link key={d} href={`/dashboard/discovery?range=${d}`} aria-current={d === range ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium ${d === range ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-neutral-300 bg-white text-neutral-900'}`}>
              {t('days', { days: d })}
            </Link>
          ))}
        </nav>
        <dl className="grid min-w-0" data-testid="discovery-analytics">
          {row(t('reach'), analytics.reach)}
          {row(t('impressions'), analytics.impressions)}
          {adv ? (
            <>
              {row(t('opened'), adv.opened)}
              {row(t('followed', { days: adv.conversionWindowDays }), adv.followed)}
              {row(t('followRate'), adv.followRatePercent, '%')}
            </>
          ) : null}
        </dl>
        {adv ? (
          <div className="grid gap-1">
            <h3 className="text-sm font-medium text-neutral-900">{t('byMode')}</h3>
            <dl className="grid min-w-0">{DISCOVERY_ANALYTICS_MODES.map((m) => row(t(`mode.${m}`), adv.byMode[m]))}</dl>
          </div>
        ) : advancedLocked ? (
          <div role="note" className="grid gap-1 rounded-md border border-neutral-300 p-3 text-sm text-neutral-800">
            <p className="font-medium text-neutral-900">{t('lockedTitle')}</p>
            <p>{t('lockedBody')}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
