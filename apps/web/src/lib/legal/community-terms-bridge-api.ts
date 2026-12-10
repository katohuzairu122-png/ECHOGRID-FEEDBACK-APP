import 'server-only';
import { publicApiFetch } from '@/lib/public-api-client';
import { legalLocale } from './legal-acceptance-api';
import { readCommunityTermsBridge, type CommunityTermsBridge } from './community-terms-bridge';

/** LEGAL-CENTER-01F: any failure returns null, which simply hides the note; it never changes whether a customer can join. */
export async function loadCommunityTermsBridge(): Promise<CommunityTermsBridge | null> {
  try {
    return readCommunityTermsBridge(await publicApiFetch<unknown>(`/public/legal/community-terms-status?locale=${encodeURIComponent(await legalLocale())}`));
  } catch {
    return null;
  }
}
