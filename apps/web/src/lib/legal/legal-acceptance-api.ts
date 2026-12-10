import 'server-only';
import { getLocale } from 'next-intl/server';
import { publicApiFetch } from '@/lib/public-api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { readRequirements, readStatus, type AcceptanceRequirements, type AcceptanceStatus } from './legal-acceptance';

/** Web mirror of the API gate (`LEGAL_ACCEPTANCE_ENABLED`). Off unless exactly "true"; it only avoids a per-page API call, the API enforces. */
export const isLegalAcceptanceWebEnabled = (): boolean => process.env.LEGAL_ACCEPTANCE_ENABLED === 'true';

const LEGAL_LOCALES = ['en', 'fr', 'es', 'ar'];
export async function legalLocale(): Promise<string> {
  const locale = await getLocale();
  return LEGAL_LOCALES.includes(locale) ? locale : 'en';
}

/** What the registration form must present. `null` (inactive, or any failure) leaves the form exactly as it is today. */
export async function loadAcceptanceRequirements(): Promise<AcceptanceRequirements | null> {
  try {
    return readRequirements(await publicApiFetch<unknown>(`/public/legal/acceptance-requirements?locale=${encodeURIComponent(await legalLocale())}`));
  } catch {
    return null;
  }
}

/** For a signed-in customer. Fails OPEN: a status error must never lock a customer out of their account. */
export async function loadCustomerAcceptanceStatus(next: string): Promise<AcceptanceStatus | null> {
  if (!isLegalAcceptanceWebEnabled()) return null;
  const locale = await legalLocale();
  try {
    return readStatus(await customerApiFetch<unknown>(`/consents/legal-acceptance?locale=${encodeURIComponent(locale)}`, { cache: 'no-store' }, next));
  } catch (error) {
    // A redirect (expired session) is control flow, not a failure.
    if (error && typeof error === 'object' && 'digest' in error && String((error as { digest: unknown }).digest).startsWith('NEXT_REDIRECT')) throw error;
    return null;
  }
}
