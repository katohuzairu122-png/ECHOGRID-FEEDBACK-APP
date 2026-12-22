import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementHome } from '@/lib/workspace-access';
import { managementGate } from '@/lib/workspace-guard';
import { CreateBusinessForm } from './create-business-form';
import { loadBusinessAgreementRequirement } from '@/lib/legal/business-agreement-api';

/**
 * The stable business entry. Every existing sign-in path, bounce and link already targets /dashboard, so this is where the role-specific home is
 * decided (BCOMM-01) without touching authentication, the secure `next` handling or session restoration:
 *   - no business yet            -> mandatory onboarding stays right here (never bypassed);
 *   - counter staff (cashier)    -> Serve customers (managementGate redirects, unchanged);
 *   - permissions unconfirmed    -> the restricted "unavailable" state (unchanged);
 *   - owner / manager            -> the Loyalty workspace (UGS-01D; wizard or overview), else the Community hub;
 *   - any other management user  -> the Business Overview.
 * No destination here redirects back to /dashboard except the onboarding fallbacks of the pages themselves, which render, never redirect, at /dashboard.
 */
export default async function DashboardEntryPage() {
  const business = await getActiveBusiness();
  // LEGAL-CENTER-01G: null (gate off, nothing published, or any failure) leaves onboarding exactly as it is; the API enforces regardless.
  if (!business) return <CreateBusinessForm agreement={await loadBusinessAgreementRequirement()} />;
  const blocked = await managementGate();
  if (blocked) return blocked;
  redirect(managementHome(await getMyAccess()));
}
