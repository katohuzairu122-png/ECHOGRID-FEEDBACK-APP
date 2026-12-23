import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import type { SurveyAnalyticsDto, SurveyCampaignSummaryDto, SurveyLoad } from '@/lib/business-surveys-types';
import { FormatSummaryView } from '@/components/surveys/format-summary';
import { CampaignPicker } from './campaign-picker';
import { percentOrDash, SurveyFallback } from './survey-fallback';

/** Readable chart: every bar carries its number as text, so nothing depends on colour or on seeing the bar. */
function Bars({ items, label }: { items: Array<{ label: string; value: number }>; label: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm">
          <span className="truncate text-neutral-700">{item.label}</span>
          <span aria-hidden="true" className="h-2 rounded bg-neutral-100"><span className="block h-2 rounded bg-brand-700" style={{ width: `${Math.round((item.value / max) * 100)}%` }} /></span>
          <span className="font-medium text-neutral-900">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Plain-language, data-backed prompts. Each appears only when the numbers support it, so nothing here is invented. */
export function surveyInsights(a: SurveyAnalyticsDto): Array<{ id: 'lowCompletion' | 'lowest' | 'topSource'; values: Record<string, string | number> }> {
  const out: Array<{ id: 'lowCompletion' | 'lowest' | 'topSource'; values: Record<string, string | number> }> = [];
  if (a.completionRate !== null && a.started >= 5 && a.completionRate < 60) out.push({ id: 'lowCompletion', values: { rate: a.completionRate } });
  const rated = a.questions.filter((q) => q.type === 'rating' && q.average !== null && q.answered >= 3).sort((x, y) => (x.average as number) - (y.average as number));
  if (rated.length > 1 || (rated.length === 1 && (rated[0]!.average as number) < 4)) out.push({ id: 'lowest', values: { question: rated[0]!.label, average: rated[0]!.average as number } });
  const top = a.sources[0];
  if (top && a.completed >= 5) out.push({ id: 'topSource', values: { source: top.source, count: top.completed } });
  return out;
}

export function SurveyAnalyticsView({ campaigns, selected, analytics }: { campaigns: SurveyLoad<SurveyCampaignSummaryDto[]>; selected: string | null; analytics: SurveyLoad<SurveyAnalyticsDto> | null }) {
  const t = useTranslations('dashboard.surveys');
  if (campaigns.status !== 'ready') return <SurveyFallback status={campaigns.status} href="/dashboard/surveys/analytics" />;
  if (campaigns.data.length === 0) return <Card><CardContent data-testid="analytics-no-campaigns" className="py-5 text-sm text-neutral-600">{t('analytics.noCampaigns')}</CardContent></Card>;
  return (
    <div className="flex flex-col gap-6">
      <CampaignPicker campaigns={campaigns.data} selected={selected} />
      {analytics === null ? null : analytics.status !== 'ready' ? <SurveyFallback status={analytics.status} href={`/dashboard/surveys/analytics?campaign=${selected ?? ''}`} /> : <AnalyticsBody a={analytics.data} />}
    </div>
  );
}

function AnalyticsBody({ a }: { a: SurveyAnalyticsDto }) {
  const t = useTranslations('dashboard.surveys');
  if (a.started === 0) return <Card><CardContent data-testid="analytics-empty" className="py-5 text-sm text-neutral-600">{t('analytics.empty')}</CardContent></Card>;
  const insights = surveyInsights(a);
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([['started', a.started], ['completed', a.completed], ['rate', percentOrDash(a.completionRate)], ['satisfaction', percentOrDash(a.satisfaction)]] as const).map(([key, value]) => (
          <div key={key} className="rounded-lg border border-neutral-200 p-4" data-testid={`analytics-${key}`}>
            <dt className="text-xs text-neutral-600">{t(`analytics.${key}`)}</dt><dd className="mt-1 text-2xl font-semibold text-neutral-900">{value}</dd>
          </div>
        ))}
      </dl>
      <Card>
        <CardHeader><CardTitle>{t('analytics.insightsHeading')}</CardTitle></CardHeader>
        <CardContent>
          {insights.length === 0 ? <p data-testid="insights-none" className="text-sm text-neutral-600">{t('analytics.insightsNone')}</p> : (
            <ul className="flex list-disc flex-col gap-1 ps-5 text-sm text-neutral-800" data-testid="insights">
              {insights.map((i) => <li key={i.id}>{t(`analytics.insight.${i.id}`, i.id === 'topSource' ? { ...i.values, source: t(`source.${i.values.source}` as never) } : i.values)}</li>)}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('analytics.trend')}</CardTitle><CardDescription>{t('analytics.trendHint')}</CardDescription></CardHeader>
        <CardContent>{a.daily.length === 0 ? <p className="text-sm text-neutral-600">{t('analytics.noTrend')}</p> : <Bars label={t('analytics.trend')} items={a.daily.map((d) => ({ label: d.date, value: d.completed }))} />}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('analytics.sources')}</CardTitle></CardHeader>
        <CardContent><Bars label={t('analytics.sources')} items={a.sources.map((s) => ({ label: t(`source.${s.source}` as never), value: s.completed }))} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('analytics.perQuestion')}</CardTitle><CardDescription>{t('analytics.perQuestionHint')}</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-5">
          {a.summaryTruncated ? <p className="text-xs text-neutral-600" data-testid="summary-truncated">{t('formats.summary.truncated')}</p> : null}
          {a.questions.map((q) => (
            <section key={q.key} aria-label={q.label} className="flex flex-col gap-2" data-testid={`question-${q.key}`}>
              <h3 className="text-sm font-semibold text-neutral-900">{q.label}</h3>
              <p className="text-xs text-neutral-600">{t('analytics.answered', { count: q.answered })}{q.average !== null && !a.format ? ` · ${t('analytics.average', { value: q.average })}` : ''}</p>
              {a.format && q.summary ? <FormatSummaryView summary={q.summary} label={q.label} /> : null}
              {!(a.format && q.summary) && q.distribution.length > 0 ? <Bars label={q.label} items={q.distribution.map((d) => ({ label: d.option, value: d.count }))} /> : null}
            </section>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
