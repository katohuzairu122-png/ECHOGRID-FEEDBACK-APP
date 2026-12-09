import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import type { BusinessSurveyDto, SurveyCampaignSummaryDto, SurveyLoad } from '@/lib/business-surveys-types';
import { LifecycleButton } from './lifecycle-button';
import { SurveyFallback } from './survey-fallback';

export interface MySurveysData { surveys: BusinessSurveyDto[]; campaigns: SurveyCampaignSummaryDto[] }
const STATUSES = ['draft', 'published', 'paused', 'closed'] as const;

/** My Surveys: search and status filter run on the server over the business's own list; lifecycle actions are the existing API steps. */
export function MySurveysView({ result, query, status, canManage }: { result: SurveyLoad<MySurveysData>; query: string; status: string; canManage: boolean }) {
  const t = useTranslations('dashboard.surveys');
  if (result.status !== 'ready') return <SurveyFallback status={result.status} href="/dashboard/surveys/my" />;
  const needle = query.trim().toLowerCase();
  const surveys = result.data.surveys.filter((s) => (!needle || s.name.toLowerCase().includes(needle)) && (!status || s.status === status));
  return (
    <div className="flex flex-col gap-6">
      <form method="get" className="flex flex-wrap items-end gap-3" role="search" aria-label={t('mine.searchLabel')}>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('mine.searchLabel')}</span>
          <input name="q" defaultValue={query} placeholder={t('mine.searchPlaceholder')} className="min-h-11 rounded-md border border-neutral-300 px-3" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('mine.statusFilter')}</span>
          <select name="status" defaultValue={status} className="min-h-11 rounded-md border border-neutral-300 px-3">
            <option value="">{t('mine.allStatuses')}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`surveyStatus.${s}`)}</option>)}
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium">{t('mine.apply')}</button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>{t('surveysHeading')}</CardTitle>
          <CardDescription>{t('surveysDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {surveys.length === 0 ? (
            <p data-testid="surveys-empty" className="text-sm text-neutral-600">{result.data.surveys.length === 0 ? t('surveysEmpty') : t('mine.noMatch')}</p>
          ) : (
            <ul data-testid="surveys-list" className="flex flex-col divide-y divide-neutral-100">
              {surveys.map((survey) => (
                <li key={survey.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-sm font-medium text-neutral-900">{survey.name}</span>
                  <span className="text-xs text-neutral-600" data-testid={`survey-status-${survey.id}`}>{t(`surveyStatus.${survey.status}`)}</span>
                  {canManage && survey.status !== 'closed' && survey.status !== 'archived' ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <Link href={`/dashboard/surveys/new?from=${survey.id}`} className="inline-flex min-h-11 items-center rounded-md border border-neutral-300 px-3 text-sm font-medium" aria-label={`${t('mine.edit')}: ${survey.name}`}>{t('mine.edit')}</Link>
                      {survey.status === 'published' ? <LifecycleButton kind="survey" id={survey.id} op="pause" label={t('lifecycle.pause')} name={survey.name} /> : null}
                      <LifecycleButton kind="survey" id={survey.id} op="close" label={t('lifecycle.close')} name={survey.name} />
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('campaignsHeading')}</CardTitle>
          <CardDescription>{t('campaignsDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {result.data.campaigns.length === 0 ? (
            <p data-testid="campaigns-empty" className="text-sm text-neutral-600">{t('campaignsEmpty')}</p>
          ) : (
            <ul data-testid="campaigns-list" className="flex flex-col divide-y divide-neutral-100">
              {result.data.campaigns.map((campaign) => (
                <li key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex flex-col">
                    <span className="text-sm font-medium text-neutral-900">{campaign.name}</span>
                    <span className="text-xs text-neutral-600">{t('mine.responsesCount', { count: campaign.completed })} · {campaign.pointsPerCompletion === null ? t('mine.noPoints') : t('mine.points', { points: campaign.pointsPerCompletion })}</span>
                  </span>
                  <span className="text-xs text-neutral-600" data-testid={`campaign-status-${campaign.id}`}>{t(`campaignStatus.${campaign.status}`)}</span>
                  {canManage && campaign.status !== 'closed' ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {campaign.status === 'draft' || campaign.status === 'paused' ? <LifecycleButton kind="campaign" id={campaign.id} op="activate" label={t('lifecycle.open')} name={campaign.name} /> : null}
                      {campaign.status === 'active' ? <LifecycleButton kind="campaign" id={campaign.id} op="pause" label={t('lifecycle.pause')} name={campaign.name} /> : null}
                      <LifecycleButton kind="campaign" id={campaign.id} op="close" label={t('lifecycle.close')} name={campaign.name} />
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
