import 'server-only';
import { customerApiFetch } from '@/lib/customer-api-client';
import { readPrivacyCenter, type PrivacyCenterData } from '@/lib/privacy-center';

const PATH = '/loyalty/dashboard/profile/privacy';

/** `null` on any failure: the page then says plainly that it is unavailable and offers nothing to change. A redirect (expired session) is control flow. */
export async function loadPrivacyCenter(): Promise<PrivacyCenterData | null> {
  try {
    return readPrivacyCenter(await customerApiFetch<unknown>('/privacy-center', { cache: 'no-store' }, PATH));
  } catch (error) {
    if (error && typeof error === 'object' && 'digest' in error && String((error as { digest: unknown }).digest).startsWith('NEXT_REDIRECT')) throw error;
    return null;
  }
}
