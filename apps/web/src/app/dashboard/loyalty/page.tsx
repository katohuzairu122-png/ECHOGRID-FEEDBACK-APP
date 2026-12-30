import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';

/**
 * Loyalty entry. Tapping Loyalty lands on the programme: set-up when the business has none (the programme page offers the programme types and the
 * Starter set-up), the live programme interface when one is set. Staff who may not configure programmes see the customer accounts instead.
 * Only presentation: each destination and the API keep their own permission checks.
 */
export default async function LoyaltyEntryPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  redirect(canConfigureProgramme(await getMyAccess()) ? '/dashboard/loyalty/programme' : '/dashboard/loyalty/accounts');
}
