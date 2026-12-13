import 'server-only';
import { isDraftLocale } from '@/i18n/runtime-locales';
import { ApiError } from '@/lib/api-error';
import { publicApiFetch } from '@/lib/public-api-client';
import {
  LEGAL_STATUS_LOCALES, selectPublishedVersion, type LegalSelection, type PublicLegalListEntry, type PublicLegalVersion,
} from './legal-center';

/** Reads ONLY the LC-01A public API; a draft is never reachable from here. Network failure is reported as 'error', never as "unavailable". */
export type Loaded<T> = { state: 'ok'; value: T } | { state: 'error'; notFound?: true };

async function read<T>(path: string): Promise<Loaded<T>> {
  try {
    return { state: 'ok', value: await publicApiFetch<T>(path) };
  } catch (error) {
    return error instanceof ApiError && error.status === 404 ? { state: 'error', notFound: true } : { state: 'error' };
  }
}

export const loadLegalIndex = () => read<PublicLegalListEntry[]>('/public/legal');

export async function loadPublishedSelection(slug: string, locale: string, jurisdiction: string): Promise<Loaded<LegalSelection>> {
  const q = (l: string) => `/public/legal/${slug}?locale=${encodeURIComponent(l)}&jurisdiction=${encodeURIComponent(jurisdiction)}`;
  // A local interface draft never requests an unapproved document locale.
  if (isDraftLocale(locale)) {
    const en = await read<{ published: PublicLegalVersion | null }>(q('en'));
    return en.state === 'error' ? en : { state: 'ok', value: selectPublishedVersion(locale, null, en.value.published) };
  }
  // Interface preview locales are not necessarily registered legal-document locales.
  // Ask only for an admissible legal locale; preserve the user's requested language for the fallback notice.
  if (!LEGAL_STATUS_LOCALES.some((item) => item.code === locale)) {
    const en = await read<{ published: PublicLegalVersion | null }>(q('en'));
    if (en.state === 'error') return en;
    return { state: 'ok', value: selectPublishedVersion(locale, null, en.value.published) };
  }
  const requested = await read<{ published: PublicLegalVersion | null }>(q(locale));
  if (requested.state === 'error') return requested;
  let governing: PublicLegalVersion | null = null;
  if (locale !== 'en') {
    const en = await read<{ published: PublicLegalVersion | null }>(q('en'));
    if (en.state === 'error') return en;
    governing = en.value.published;
  } else {
    governing = requested.value.published;
  }
  return { state: 'ok', value: selectPublishedVersion(locale, requested.value.published, governing) };
}

export const loadLegalHistory = (slug: string) => read<PublicLegalVersion[]>(`/public/legal/${slug}/history`);

/** Returns null when the version is not published or superseded (the API answers 404 for a draft). */
export async function loadLegalVersion(slug: string, id: string): Promise<Loaded<PublicLegalVersion | null>> {
  const loaded = await read<PublicLegalVersion>(`/public/legal/${slug}/versions/${id}`);
  return loaded.state === 'error' && loaded.notFound ? { state: 'ok', value: null } : loaded;
}
