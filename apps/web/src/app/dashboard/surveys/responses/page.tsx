import { loadBusinessSurveyData, safeUuid } from '@/lib/business-surveys-data';
import type { SurveyCampaignSummaryDto, SurveyResponsePageDto } from '@/lib/business-surveys-types';
import { SurveyResponsesView } from '../responses-view';

export default async function SurveyResponsesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const campaigns = await loadBusinessSurveyData<SurveyCampaignSummaryDto[]>('/surveys/campaigns/summary');
  const selected = safeUuid(sp.campaign) ?? (campaigns.status === 'ready' ? (campaigns.data[0]?.id ?? null) : null);
  const cursor = typeof sp.cursor === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(sp.cursor) ? sp.cursor : null;
  const page = selected
    ? await loadBusinessSurveyData<SurveyResponsePageDto>(`/surveys/campaigns/${selected}/responses?limit=20${cursor ? `&cursor=${cursor}` : ''}`)
    : null;
  const exportStatus = sp.export === 'failed' || sp.export === 'forbidden' ? sp.export : null;
  return <SurveyResponsesView campaigns={campaigns} selected={selected} page={page} exportStatus={exportStatus} />;
}
