import { getMyAccess } from '@/lib/permissions';
import { loadBusinessSurveyData } from '@/lib/business-surveys-data';
import type { BusinessSurveyDto, SurveyCampaignSummaryDto, SurveyLoad } from '@/lib/business-surveys-types';
import { MySurveysView, type MySurveysData } from '../my-surveys-view';

export default async function MySurveysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 100) : '';
  const status = typeof sp.status === 'string' ? sp.status : '';
  const [surveys, campaigns, access] = await Promise.all([
    loadBusinessSurveyData<BusinessSurveyDto[]>('/surveys'),
    loadBusinessSurveyData<SurveyCampaignSummaryDto[]>('/surveys/campaigns/summary'),
    getMyAccess(),
  ]);
  const result: SurveyLoad<MySurveysData> =
    surveys.status !== 'ready' ? surveys : campaigns.status !== 'ready' ? campaigns : { status: 'ready', data: { surveys: surveys.data, campaigns: campaigns.data } };
  return <MySurveysView result={result} query={q} status={status} canManage={access.permissions.has('survey:manage')} />;
}
