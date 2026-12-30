import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';
import { apiFetch } from '@/lib/api-client';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';

/**
 * Loyalty entry. A business that has finished setting up (it has an active programme) lands on the Card tab; one that has not lands on the
 * programme page to select and configure its programme first (the page also offers the Starter set-up). Staff who may not configure programmes
 * see the customer accounts. If the programme state cannot be read, the programme page is the safe landing.
 * Only presentation: each destination and the API keep their own permission checks.
 */
export default async function LoyaltyEntryPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  if (!canConfigureProgramme(await getMyAccess())) redirect('/dashboard/loyalty/accounts');
  const setUp = await apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id })
    .then((overview) => overview.programmes.some((p) => p.status === 'active'), () => false);
  redirect(setUp ? '/dashboard/loyalty/card' : '/dashboard/loyalty/programme');
}
