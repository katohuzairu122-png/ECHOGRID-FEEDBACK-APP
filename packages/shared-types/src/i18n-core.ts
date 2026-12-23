import { INTENDED_UI_LOCALES, isRegisteredLocale, LOCALE_REGISTRY, type InterfaceLocale } from './locale-registry';

/**
 * NGMP-07: the zod-free part of the interface-locale helpers. Client components import THIS module (deep path) so a library-sized validation runtime is not
 * pulled into the shared first-load shell of every route. `i18n.ts` re-exports everything here, so existing imports keep working unchanged.
 */

/** The earlier I18N-D01 plan is historical only; never use aliases as interface or persistence codes. */
export const HISTORICAL_LOCALE_ALIASES = { tl: 'fil', zh: 'zh-Hans' } as const;

export function isRtlLocale(locale: string | null | undefined): boolean {
  return isRegisteredLocale(locale) && LOCALE_REGISTRY[locale].direction === 'rtl';
}

export function textDirection(locale: string | null | undefined): 'rtl' | 'ltr' {
  return isRtlLocale(locale) ? 'rtl' : 'ltr';
}

export const DEFAULT_LOCALE = 'en' satisfies (typeof INTENDED_UI_LOCALES)[number];

/**
 * Matches businesses.defaultTimezone's DB default exactly (see
 * apps/api/src/db/schema/businesses.ts) -- the fallback every locale
 * resolution path (apps/web's i18n/request.ts, the customer dashboard
 * layout, the anonymous QR pages) uses when a business's own timezone
 * can't be resolved.
 */
export const DEFAULT_TIMEZONE = 'UTC';

/** An ACTIVE interface locale (the type `localeSchema` infers). */
export type Locale = InterfaceLocale;

export const LOCALE_LABELS = Object.fromEntries(
  INTENDED_UI_LOCALES.map((code) => [code, LOCALE_REGISTRY[code].nativeName]),
) as Record<Locale, string>;

const isInterfaceLocale = (value: unknown): value is InterfaceLocale =>
  typeof value === 'string' && (INTENDED_UI_LOCALES as readonly string[]).includes(value);

/** Same outcome as parsing with `localeSchema`: an exact, currently available code, else the default. */
export function resolveSupportedLocale(candidate: string | null | undefined): Locale {
  return isInterfaceLocale(candidate) && LOCALE_REGISTRY[candidate].available ? candidate : DEFAULT_LOCALE;
}
