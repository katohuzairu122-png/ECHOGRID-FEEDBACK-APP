import { loadBusinessSurveyData, safeUuid } from '@/lib/business-surveys-data';
import type { SurveyAnalyticsDto, SurveyCampaignSummaryDto } from '@/lib/business-surveys-types';
import { SurveyAnalyticsView } from '../analytics-view';

export default async function SurveyAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const campaigns = await loadBusinessSurveyData<SurveyCampaignSummaryDto[]>('/surveys/campaigns/summary');
  const selected = safeUuid(sp.campaign) ?? (campaigns.status === 'ready' ? (campaigns.data[0]?.id ?? null) : null);
  const analytics = selected ? await loadBusinessSurveyData<SurveyAnalyticsDto>(`/surveys/campaigns/${selected}/analytics`) : null;
  return <SurveyAnalyticsView campaigns={campaigns} selected={selected} analytics={analytics} />;
}
