import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui';
import type { SurveyCampaignSummaryDto, SurveyLoad, SurveyResponsePageDto } from '@/lib/business-surveys-types';
import { CampaignPicker } from './campaign-picker';
import { SurveyFallback } from './survey-fallback';

/** Mirrors the API cap (EXPORT_ROW_MAX); the API reports truncation itself. */
const EXPORT_MAX = '5,000';

function Value({ value, type }: { value: unknown; type?: string }) {
  const t = useTranslations('dashboard.surveys.responses');
  if (typeof value === 'boolean') return <>{value ? t('yes') : t('no')}</>;
  // A ranking is an ordered answer: show the positions, not a bare list.
  if (Array.isArray(value) && type === 'ranking') return <>{value.map((v, i) => `${i + 1}. ${String(v)}`).join(' · ')}</>;
  if (Array.isArray(value)) return <>{value.join(', ')}</>;
  if (value === null || value === undefined || value === '') return <>{t('noAnswer')}</>;
  return <>{String(value)}</>;
}

/** Responses: anonymous by design (a short reference, never a name, phone or email). Individual answers need survey:responses:view. */
export function SurveyResponsesView({ campaigns, selected, page, exportStatus = null }: { campaigns: SurveyLoad<SurveyCampaignSummaryDto[]>; selected: string | null; page: SurveyLoad<SurveyResponsePageDto> | null; exportStatus?: 'failed' | 'forbidden' | null }) {
  const t = useTranslations('dashboard.surveys');
  if (campaigns.status !== 'ready') return <SurveyFallback status={campaigns.status} href="/dashboard/surveys/responses" />;
  if (campaigns.data.length === 0) return <Card><CardContent data-testid="responses-no-campaigns" className="py-5 text-sm text-neutral-600">{t('responses.noCampaigns')}</CardContent></Card>;
  const base = `/dashboard/surveys/responses?campaign=${selected ?? ''}`;
  return (
    <div className="flex flex-col gap-4">
      <CampaignPicker campaigns={campaigns.data} selected={selected} />
      <p className="text-sm text-neutral-600">{t('responses.privacy')}</p>
      {exportStatus ? <p role="alert" data-testid="export-status" className="rounded-md border border-neutral-300 px-3 py-2 text-sm">{t(exportStatus === 'forbidden' ? 'responses.exportForbidden' : 'responses.exportFailed')}</p> : null}
      {page === null ? null : page.status === 'forbidden' ? (
        <Card><CardContent role="status" data-state="forbidden" className="py-5 text-sm">{t('responses.forbidden')}</CardContent></Card>
      ) : page.status === 'unavailable' ? (
        <SurveyFallback status="unavailable" href={base} />
      ) : page.data.items.length === 0 ? (
        <Card><CardContent data-testid="responses-empty" className="py-5 text-sm text-neutral-600">{t('responses.empty')}</CardContent></Card>
      ) : (
        <>
          {selected ? (
            <form method="post" action="/dashboard/surveys/responses/export" className="flex flex-col gap-1" data-testid="responses-export">
              <input type="hidden" name="campaign" value={selected} />
              <button type="submit" className="inline-flex min-h-11 w-fit items-center rounded-md border border-neutral-300 px-4 text-sm font-medium">{t('responses.exportButton')}</button>
              <p className="text-xs text-neutral-600">{t('responses.exportHint', { max: EXPORT_MAX })}</p>
            </form>
          ) : null}
          <ul className="flex flex-col gap-3" data-testid="responses-list">
            {page.data.items.map((item) => (
              <li key={`${item.ref}-${item.completedAt}`}>
                <Card>
                  <CardContent className="flex flex-col gap-2 py-4">
                    <p className="text-xs text-neutral-600">{t('responses.ref', { ref: item.ref })} · {t(`source.${item.source}` as never)} · <time dateTime={item.completedAt}>{item.completedAt.slice(0, 16).replace('T', ' ')}</time></p>
                    <dl className="flex flex-col gap-1 text-sm">
                      {item.answers.map((a) => (
                        <div key={a.key}><dt className="text-neutral-600">{a.label}</dt><dd className="font-medium text-neutral-900"><Value value={a.value} type={a.type} /></dd></div>
                      ))}
                    </dl>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
          {page.data.nextCursor ? <Link href={`${base}&cursor=${encodeURIComponent(page.data.nextCursor)}`} className="inline-flex min-h-11 w-fit items-center rounded-md border border-neutral-300 px-4 text-sm font-medium">{t('responses.loadMore')}</Link> : null}
        </>
      )}
    </div>
  );
}
