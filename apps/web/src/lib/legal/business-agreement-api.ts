import 'server-only';
import { publicApiFetch } from '@/lib/public-api-client';
import { legalLocale } from './legal-acceptance-api';
import { readBusinessAgreementRequirement, readB2bTermsBridge, type BusinessAgreementRequirement, type B2bTermsBridge } from './business-agreement';

/** What business creation must present. `null` (inactive, or any failure) leaves the form exactly as it is today; the API enforces regardless. */
export async function loadBusinessAgreementRequirement(): Promise<BusinessAgreementRequirement | null> {
  try {
    return readBusinessAgreementRequirement(await publicApiFetch<unknown>(`/public/legal/business-agreement-requirement?locale=${encodeURIComponent(await legalLocale())}`));
  } catch {
    return null;
  }
}

/** Any failure returns null, which simply hides the note; it never changes whether B2B terms can be accepted. */
export async function loadB2bTermsBridge(): Promise<B2bTermsBridge | null> {
  try {
    return readB2bTermsBridge(await publicApiFetch<unknown>('/public/legal/b2b-terms-status'));
  } catch {
    return null;
  }
}
