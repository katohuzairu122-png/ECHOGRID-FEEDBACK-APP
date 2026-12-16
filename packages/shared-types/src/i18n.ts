import { z } from 'zod';
import { INTENDED_UI_LOCALES, isRegisteredLocale, LOCALE_REGISTRY } from './locale-registry';

export * from './locale-registry';
export * from './translation-classification';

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

// Reading or rolling back must tolerate any stored approved-scope value. Only
// active choices may be written. Never reuse this schema for legal/content locales.
export const storedInterfaceLocaleSchema = z.enum(INTENDED_UI_LOCALES);
export const localeSchema = storedInterfaceLocaleSchema.refine((code) => LOCALE_REGISTRY[code].available, {
  message: 'This interface language is not available.',
});

export type Locale = z.infer<typeof localeSchema>;

export const LOCALE_LABELS = Object.fromEntries(
  INTENDED_UI_LOCALES.map((code) => [code, LOCALE_REGISTRY[code].nativeName]),
) as Record<Locale, string>;

export function resolveSupportedLocale(candidate: string | null | undefined): Locale {
  const parsed = localeSchema.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_LOCALE;
}

/**
 * Customer language preference (customer + public surfaces). `null` means
 * "no saved choice": the web falls back to the locale cookie, then the
 * business default, then DEFAULT_LOCALE. Staff locale stays business-configured.
 */
export const customerLanguageSchema = z.object({ locale: storedInterfaceLocaleSchema.nullable() });
export const updateCustomerLanguageSchema = z.object({ locale: localeSchema });

export type CustomerLanguageDto = z.infer<typeof customerLanguageSchema>;
export type UpdateCustomerLanguageInput = z.infer<typeof updateCustomerLanguageSchema>;
