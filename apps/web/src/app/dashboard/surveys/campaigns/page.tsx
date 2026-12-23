import { getMyAccess } from '@/lib/permissions';
import { loadTcsaStaff } from '@/lib/tcsa-data';
import { loadBusinessSurveyData } from '@/lib/business-surveys-data';
import { getActiveBusiness } from '@/lib/business';
import type { BusinessSurveyDto } from '@/lib/business-surveys-types';
import type { TcsaPublicationRow, TcsaUsage } from '@/lib/tcsa-types';
import { UsagePanel } from '@/components/tcsa/usage-panel';
import { apiFetch } from '@/lib/api-client';
import { CampaignsView } from './campaigns-view';

/** Member campaigns (TCSA). Reading needs survey:view and publishing survey:manage; the API enforces both, this only shapes the screen. */
export default async function CampaignsPage() {
  const [access, business, publications, surveys, usage] = await Promise.all([
    getMyAccess(), getActiveBusiness(), loadTcsaStaff<TcsaPublicationRow[]>('/tcsa/publications'), loadBusinessSurveyData<BusinessSurveyDto[]>('/surveys'), loadTcsaStaff<TcsaUsage>('/tcsa/usage'),
  ]);
  const options = surveys.status === 'ready' ? surveys.data.filter((s) => s.status === 'published').map((s) => ({ id: s.id, name: s.name })) : [];
  const branches = business ? await apiFetch<{ id: string; name: string }[]>('/branches', { businessId: business.id, cache: 'no-store' }).catch(() => []) : [];
  return (
    <div className="flex flex-col gap-6">
      <UsagePanel usage={usage} />
      <CampaignsView branches={branches.map((b) => ({ id: b.id, name: b.name }))} publications={publications} canManage={access.permissions.has('survey:manage')} currency={business?.defaultCurrency ?? ''} surveys={options} />
    </div>
  );
}
