import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import type { SurveyLoad, SurveyOverviewDto } from '@/lib/business-surveys-types';
import { percentOrDash, SurveyFallback } from './survey-fallback';

/** Overview: only figures the API measured. A missing rate or satisfaction is shown as an em dash, never as zero. */
export function SurveyOverviewView({ result }: { result: SurveyLoad<SurveyOverviewDto> }) {
  const t = useTranslations('dashboard.surveys');
  if (result.status !== 'ready') return <SurveyFallback status={result.status} href="/dashboard/surveys" />;
  const o = result.data;
  if (o.surveys.total === 0) {
    return (
      <Card>
        <CardContent data-testid="overview-empty" className="flex flex-col gap-3 py-6">
          <h2 className="text-lg font-semibold text-neutral-900">{t('overview.emptyTitle')}</h2>
          <p className="text-sm text-neutral-600">{t('overview.emptyBody')}</p>
          <Link href="/dashboard/surveys/templates" className="inline-flex min-h-11 w-fit items-center rounded-md bg-brand-700 px-4 text-sm font-semibold text-white">
            {t('overview.startFromTemplate')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  const stats: Array<[string, string, string]> = [
    ['surveys', t('overview.totalSurveys'), String(o.surveys.total)],
    ['active', t('overview.activeCampaigns'), String(o.campaigns.active)],
    ['responses', t('overview.responses'), String(o.responses.completed)],
    ['rate', t('overview.completionRate'), percentOrDash(o.responses.completionRate)],
    ['satisfaction', t('overview.satisfaction'), percentOrDash(o.satisfaction)],
  ];
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map(([key, label, value]) => (
          <div key={key} className="rounded-lg border border-neutral-200 p-4" data-testid={`stat-${key}`}>
            <dt className="text-xs text-neutral-600">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold text-neutral-900">{value}</dd>
          </div>
        ))}
      </dl>
      <Card>
        <CardHeader>
          <CardTitle>{t('overview.recentHeading')}</CardTitle>
          <CardDescription>{t('overview.recentDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {o.recent.length === 0 ? (
            <p data-testid="recent-empty" className="text-sm text-neutral-600">{t('overview.recentEmpty')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-neutral-100">
              {o.recent.map((item, index) => (
                <li key={`${item.campaignId}-${item.completedAt}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-medium text-neutral-900">{item.campaignName}</span>
                  <span className="text-neutral-600">{t(`source.${item.source}` as never)} · <time dateTime={item.completedAt}>{item.completedAt.slice(0, 10)}</time></span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
