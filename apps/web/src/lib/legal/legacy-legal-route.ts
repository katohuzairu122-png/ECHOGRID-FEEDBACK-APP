import 'server-only';
import { getLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { loadPublishedSelection } from './legal-center-api';

type LegacySlug = 'terms-of-service' | 'privacy-policy' | 'cookie-notice';

/** Keep the existing interim document reachable until a published replacement exists.
 * An unavailable API never turns a legacy link into a broken legal document route.
 */
export async function redirectToPublishedLegalDocument(slug: LegacySlug): Promise<void> {
  const locale = await getLocale();
  const selection = await loadPublishedSelection(slug, locale, 'GLOBAL');
  if (selection.state === 'ok' && selection.value.state === 'published') {
    redirect(`/legal/${slug}`);
  }
}
