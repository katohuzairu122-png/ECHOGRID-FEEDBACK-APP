import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { customerLanguageSchema, localeSchema, type Locale } from '@echo-grid-feedback/shared-types';
import { API_BASE_URL, parseEnvelope } from './api-client';
import { getCustomerToken } from './customer-session';
import { readLocalPreviewLocale } from '@/i18n/local-preview';
import type { RuntimeLocale } from '@/i18n/runtime-locales';
import { LOCALE_COOKIE } from './locale-cookie';

/**
 * The customer's saved language, or null. Quiet by design: any failure
 * (no session, expired token, 404/5xx, endpoint not deployed yet, network)
 * degrades to null so a language lookup can never break or redirect a page.
 */
async function fetchSavedLocale(): Promise<Locale | null> {
  const token = await getCustomerToken();
  if (!token) return null;
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/customer-language`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = customerLanguageSchema.safeParse(await parseEnvelope<unknown>(response));
    if (!data.success) return null;
    const released = localeSchema.safeParse(data.data.locale);
    return released.success ? released.data : null;
  } catch {
    return null;
  }
}

export async function readCookieLocale(): Promise<Locale | null> {
  const parsed = localeSchema.safeParse((await cookies()).get(LOCALE_COOKIE)?.value);
  return parsed.success ? parsed.data : null;
}

/**
 * Language override for customer + public surfaces. Precedence:
 * saved customer preference > locale cookie. The caller then falls back to
 * the business default and finally DEFAULT_LOCALE. Memoized per request
 * (request.ts and the nested layouts all ask).
 */
export const getLocaleOverride = cache(async (): Promise<RuntimeLocale | null> => {
  return (await readLocalPreviewLocale()) ?? (await fetchSavedLocale()) ?? (await readCookieLocale());
});
