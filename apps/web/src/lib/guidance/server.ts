import 'server-only';
import { canConfigureProgramme, classifyWorkspace, type MyAccess } from '@/lib/permissions';
import { loyaltySubnavEntries } from '@/app/dashboard/loyalty/loyalty-subnav';
import { eligibleTutorialIds } from './eligibility';
import { customerSubject, guidanceScope } from './scope';

export interface GuidanceContextProps {
  scope: string;
  eligible: string[];
  gettingStarted: { href: string } | null;
}

/**
 * Business guidance for the signed-in staff member in the active business. None while impersonating (an administrator's view must not write
 * the user's preferences) or before a business exists (onboarding). Eligibility comes from the same authorized destinations as the menus.
 */
export async function businessGuidance(input: {
  userId: string | undefined; businessId: string | undefined; access: MyAccess; authorizedHrefs: readonly string[]; impersonating: boolean;
}): Promise<GuidanceContextProps | null> {
  if (!input.userId || !input.businessId || input.impersonating) return null;
  const kind = classifyWorkspace(input.access);
  const hrefs = [...input.authorizedHrefs, ...loyaltySubnavEntries(input.access).map((entry) => entry.href)];
  return {
    scope: await guidanceScope('business', input.userId, input.businessId),
    eligible: eligibleTutorialIds('business', kind, hrefs),
    gettingStarted: kind === 'management' && canConfigureProgramme(input.access) ? { href: '/dashboard/loyalty' } : null,
  };
}

/** Customer guidance, scoped to the customer's stable subject; none when the session token cannot be read. */
export async function customerGuidance(token: string | undefined, authorizedHrefs: readonly string[]): Promise<GuidanceContextProps | null> {
  const subject = customerSubject(token);
  if (!subject) return null;
  return {
    scope: await guidanceScope('customer', subject),
    eligible: eligibleTutorialIds('customer', 'customer', authorizedHrefs),
    gettingStarted: { href: '/loyalty/dashboard/loyalties' },
  };
}
