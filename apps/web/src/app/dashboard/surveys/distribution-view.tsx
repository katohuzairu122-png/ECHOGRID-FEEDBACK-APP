import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui';
import type { SurveyCampaignSummaryDto, SurveyLoad } from '@/lib/business-surveys-types';
import { SurveyShareCard } from './share-card';
import { SurveyFallback } from './survey-fallback';

/** Distribution: survey-specific link and QR, who may answer, and where the campaign is surfaced. No message is sent from here. */
export function SurveyDistributionView({ result }: { result: SurveyLoad<SurveyCampaignSummaryDto[]> }) {
  const t = useTranslations('dashboard.surveys');
  if (result.status !== 'ready') return <SurveyFallback status={result.status} href="/dashboard/surveys/distribution" />;
  const campaigns = result.data.filter((c) => c.status !== 'closed');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600">{t('distribution.channelsNote')}</p>
      {campaigns.length === 0 ? (
        <Card><CardContent data-testid="distribution-empty" className="py-5 text-sm text-neutral-600">{t('distribution.empty')}</CardContent></Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {campaigns.map((c) => (
            <li key={c.id}>
              <Card>
                <CardContent className="flex flex-col gap-3 py-5" data-testid={`distribution-${c.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-neutral-900">{c.name}</h2>
                    <span className="text-xs text-neutral-600">{t(`campaignStatus.${c.status as 'draft' | 'active' | 'paused'}`)}</span>
                  </div>
                  <dl className="grid gap-1 text-sm text-neutral-700 sm:grid-cols-2">
                    <div><dt className="inline text-neutral-600">{t('distribution.eligibility')}: </dt><dd className="inline">{t(`audience.${c.audienceClass}` as never)}</dd></div>
                    <div><dt className="inline text-neutral-600">{t('distribution.repeat')}: </dt><dd className="inline">{t(`repeat.${c.repeatPolicy}` as never)}</dd></div>
                    <div><dt className="inline text-neutral-600">{t('distribution.availability')}: </dt><dd className="inline">{c.startsAt || c.endsAt ? `${c.startsAt?.slice(0, 10) ?? '…'} – ${c.endsAt?.slice(0, 10) ?? '…'}` : t('distribution.noWindow')}</dd></div>
                    <div><dt className="inline text-neutral-600">{t('distribution.target')}: </dt><dd className="inline">{c.maxResponses === null ? t('distribution.noTarget') : t('distribution.progress', { done: c.completed, target: c.maxResponses })}</dd></div>
                    <div className="sm:col-span-2">{c.exposeInQrResolver ? t('distribution.partnerQr') : t('distribution.linkOnly')}</div>
                  </dl>
                  {c.status === 'active' ? <SurveyShareCard campaignId={c.id} name={c.name} /> : <p className="text-sm text-neutral-600" data-testid={`not-open-${c.id}`}>{t('distribution.notOpen')}</p>}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
