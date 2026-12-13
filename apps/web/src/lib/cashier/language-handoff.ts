import { localeSchema, type Locale } from '@echo-grid-feedback/shared-types';

// Existing cashier targets in wrangler.toml. The dashboard Worker does not
// have CASHIER_HOST, so it cannot verify that variable against the target.
const CASHIER_ORIGINS: ReadonlySet<string> = new Set([
  'https://cashier.echo-grid.uk',
  'https://echo-grid-feedback-cashier-staging.katohuzairu122.workers.dev',
]);
const OFFER_FRAGMENT = '#cashier-language=';

function trustedUrl(input: string | null | undefined, path: string): URL | null {
  try {
    const url = new URL(input ?? '');
    return CASHIER_ORIGINS.has(url.origin) && !url.username && !url.password && !url.search && !url.hash && url.pathname === path
      ? url : null;
  } catch {
    return null;
  }
}

/** No request-derived target, no referrer data: the fragment contains only an active locale tag. */
export function cashierLaunchWithLanguage(url: string | null, candidate: string): string | null {
  const target = trustedUrl(url, '/cashier');
  const locale = localeSchema.safeParse(candidate);
  if (!target || !locale.success) return url;
  target.pathname = '/cashier/login';
  target.hash = OFFER_FRAGMENT + locale.data;
  return target.href;
}

/** The receiving host must match its own configured approved cashier origin. */
export function isTrustedCashierLanguageHost(configuredOrigin: string | undefined, requestHost: string | null): boolean {
  const target = trustedUrl(configuredOrigin, '/');
  return target !== null && target.host === requestHost;
}

export function readCashierLanguageOffer(fragment: string): Locale | null {
  if (!fragment.startsWith(OFFER_FRAGMENT)) return null;
  const locale = localeSchema.safeParse(fragment.slice(OFFER_FRAGMENT.length));
  return locale.success ? locale.data : null;
}
