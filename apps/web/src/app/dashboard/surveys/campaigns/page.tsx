import { getMyAccess } from '@/lib/permissions';
import { loadTcsaStaff } from '@/lib/tcsa-data';
import { loadBusinessSurveyData } from '@/lib/business-surveys-data';
import { getActiveBusiness } from '@/lib/business';
import type { BusinessSurveyDto } from '@/lib/business-surveys-types';
import type { TcsaPublicationRow } from '@/lib/tcsa-types';
import { CampaignsView } from './campaigns-view';

/** Member campaigns (TCSA). Reading needs survey:view and publishing survey:manage; the API enforces both, this only shapes the screen. */
export default async function CampaignsPage() {
  const [access, business, publications, surveys] = await Promise.all([
    getMyAccess(), getActiveBusiness(), loadTcsaStaff<TcsaPublicationRow[]>('/tcsa/publications'), loadBusinessSurveyData<BusinessSurveyDto[]>('/surveys'),
  ]);
  const options = surveys.status === 'ready' ? surveys.data.filter((s) => s.status === 'published').map((s) => ({ id: s.id, name: s.name })) : [];
  return <CampaignsView publications={publications} canManage={access.permissions.has('survey:manage')} currency={business?.defaultCurrency ?? ''} surveys={options} />;
}
