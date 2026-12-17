import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { apiFetch } from '@/lib/api-client';
import { classifyReadFailure } from '@/lib/read-failure';
import { PartnerTermsView, type PartnerTermsData, type PartnerTermsDto, type PartnerStatusData } from './partner-terms-view';
import { parsePartnerEnrollment } from './partner-status';

/** PCA-01: no consent or enrollment write is exposed by this workspace.
 * The current terms and the business's recorded enrollment are independent reads. */
export default async function PartnerTermsPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const options = { businessId: business.id, cache: 'no-store' as const };
  let result: PartnerTermsData;
  try {
    const data = await apiFetch<PartnerTermsDto>('/partner-credits/consent/terms', options);
    result = { status: 'ready', data };
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    result = { status: failure === 'forbidden' ? 'forbidden' : 'unavailable' };
  }
  if (result.status !== 'ready') return <PartnerTermsView result={result} />;

  let enrollment: PartnerStatusData;
  try {
    const data = parsePartnerEnrollment(await apiFetch<unknown>('/partner-credits/consent/status', options), business.id);
    enrollment = data ?? { status: 'unavailable' };
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    enrollment = { status: failure === 'forbidden' ? 'forbidden' : 'unavailable' };
  }
  const access = await getMyAccess();
  return <PartnerTermsView result={result} enrollment={enrollment} canViewSettlements={access.known && access.permissions.has('settlement:view')} />;
}
