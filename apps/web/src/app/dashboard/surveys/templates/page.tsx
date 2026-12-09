import { getMyAccess } from '@/lib/permissions';
import { SurveyTemplatesView } from '../templates-view';

export default async function SurveyTemplatesPage() {
  return <SurveyTemplatesView canManage={(await getMyAccess()).permissions.has('survey:manage')} />;
}
