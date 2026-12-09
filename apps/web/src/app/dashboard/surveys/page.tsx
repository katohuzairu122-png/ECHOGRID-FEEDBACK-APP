import { loadBusinessSurveyData } from '@/lib/business-surveys-data';
import type { SurveyOverviewDto } from '@/lib/business-surveys-types';
import { SurveyOverviewView } from './overview-view';

/** Surveys > Overview. Every figure comes from the API's own counts; nothing is estimated here. */
export default async function SurveysOverviewPage() {
  return <SurveyOverviewView result={await loadBusinessSurveyData<SurveyOverviewDto>('/surveys/overview')} />;
}
