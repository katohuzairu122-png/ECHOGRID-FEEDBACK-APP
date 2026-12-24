import 'server-only';
import { canConfigureProgramme, classifyWorkspace, type MyAccess } from '@/lib/permissions';
import { loyaltySubnavEntries } from '@/app/dashboard/loyalty/loyalty-subnav';
import { eligibleTutorialIds } from './eligibility';
import { customerSubject, guidanceScope } from './scope';
import type { GuidanceProgressDto } from '@echo-grid-feedback/shared-types';
import { API_BASE_URL, apiFetch, parseEnvelope } from '@/lib/api-client';

export interface GuidanceContextProps {
  scope: string;
  eligible: string[];
  /** HFR-09B: the verified workspace audience (from the server's own role classification); cashiers receive no unsolicited offers. */
  audience: 'management' | 'cashier' | 'customer' | 'unavailable';
  gettingStarted: { href: string } | null;
  /** UGS-02: the account's saved progress, or null when it cannot be read (the browser copy then keeps working). */
  initialProgress: GuidanceProgressDto | null;
}

async function staffProgress(businessId: string): Promise<GuidanceProgressDto | null> {
  try { return await apiFetch<GuidanceProgressDto>('/staff-guidance-progress', { businessId, cache: 'no-store' }); } catch { return null; }
}

async function customerProgress(token: string): Promise<GuidanceProgressDto | null> {
  try {
    const response = await fetch(API_BASE_URL + '/api/v1/customer-guidance-progress', { cache: 'no-store', headers: { Authorization: 'Bearer ' + token } });
    return response.ok ? await parseEnvelope<GuidanceProgressDto>(response) : null;
  } catch { return null; }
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
    audience: kind,
    gettingStarted: kind === 'management' && canConfigureProgramme(input.access) ? { href: '/dashboard/loyalty' } : null,
    initialProgress: await staffProgress(input.businessId),
  };
}

/** Customer guidance, scoped to the customer's stable subject; none when the session token cannot be read. */
export async function customerGuidance(token: string | undefined, authorizedHrefs: readonly string[]): Promise<GuidanceContextProps | null> {
  const subject = customerSubject(token);
  if (!subject) return null;
  return {
    scope: await guidanceScope('customer', subject),
    eligible: eligibleTutorialIds('customer', 'customer', authorizedHrefs),
    audience: 'customer',
    gettingStarted: { href: '/loyalty/dashboard/loyalties' },
    initialProgress: token ? await customerProgress(token) : null,
  };
}
