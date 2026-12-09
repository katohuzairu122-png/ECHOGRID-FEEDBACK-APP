import { loadBusinessSurveyData } from '@/lib/business-surveys-data';
import type { SurveyCampaignSummaryDto } from '@/lib/business-surveys-types';
import { SurveyDistributionView } from '../distribution-view';

export default async function SurveyDistributionPage() {
  return <SurveyDistributionView result={await loadBusinessSurveyData<SurveyCampaignSummaryDto[]>('/surveys/campaigns/summary')} />;
}
