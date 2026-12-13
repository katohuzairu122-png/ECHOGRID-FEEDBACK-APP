'use server';

import { cookies } from 'next/headers';
import { canPreviewLanguages } from '@/i18n/local-preview';
import { selectRuntimeLocale } from '@/i18n/runtime-locales';
import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from '@/lib/locale-cookie';

export interface LanguageActionResult {
  ok: boolean;
}

/** Save the authenticated preference first; visitors keep a cookie-only preference. */
export async function setLanguageAction(candidate: string, browserOnly = false): Promise<LanguageActionResult> {
  const preview = await canPreviewLanguages();
  const locale = selectRuntimeLocale(candidate, preview);
  if (!locale) return { ok: false };

  // Isolated preview uses the existing cookie; never write an account preference.
  const token = preview || browserOnly === true ? null : await getCustomerToken();
  if (token) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/customer-language`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale: locale }),
      });
      if (!response.ok) return { ok: false };
    } catch {
      return { ok: false };
    }
  }
  (await cookies()).set(LOCALE_COOKIE, locale, {
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
  });

  return { ok: true };
}
