import 'server-only';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { configuredCashierHost } from './host';
import { isTrustedCashierLanguageHost } from './language-handoff';
import { getCashierAccessToken, getCashierRefreshToken } from './session';

/** Do not let a launch from another browser context replace a terminal preference. */
export async function canOfferCashierLanguage(): Promise<boolean> {
  const host = (await headers()).get('host');
  if (host !== configuredCashierHost() || !isTrustedCashierLanguageHost(process.env.CASHIER_APP_URL, host)) return false;
  const [store, access, refresh] = await Promise.all([cookies(), getCashierAccessToken(), getCashierRefreshToken()]);
  return !store.has(LOCALE_COOKIE) && !access && !refresh;
}
