'use server';

import { cookies } from 'next/headers';
import { localeSchema } from '@echo-grid-feedback/shared-types';
import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from '@/lib/locale-cookie';

export interface LanguageActionResult {
  ok: boolean;
}

/** Save the authenticated preference first; visitors keep a cookie-only preference. */
export async function setLanguageAction(candidate: string): Promise<LanguageActionResult> {
  const parsed = localeSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false };

  const token = await getCustomerToken();
  if (token) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/customer-language`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale: parsed.data }),
      });
      if (!response.ok) return { ok: false };
    } catch {
      return { ok: false };
    }
  }
  (await cookies()).set(LOCALE_COOKIE, parsed.data, {
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
  });

  return { ok: true };
}
