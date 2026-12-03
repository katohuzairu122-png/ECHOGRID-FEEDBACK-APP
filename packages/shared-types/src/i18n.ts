import { z } from 'zod';

/**
 * Languages the platform has translation files for (i18n & Multi-Currency
 * Block 2 ships messages/en, messages/es, messages/fr, messages/ar). Deliberately a
 * closed enum, not a freeform BCP-47 string: default_locale drives both
 * Intl formatting (which would accept almost any tag) AND UI string lookup
 * (which only resolves for languages we've actually translated) -- allowing
 * an untranslated tag here would silently produce a half-localized business
 * (correct number formats, English-only text), which is worse than not
 * offering the option. Grow this list only in lockstep with adding a real
 * messages/<locale> directory (Block 2 onward).
 */
export const SUPPORTED_LOCALES = ['en', 'es', 'fr', 'ar'] as const;

/**
 * I18N-D01: the Owner-approved additional languages. These are a ROADMAP, deliberately NOT part of SUPPORTED_LOCALES:
 * a language joins SUPPORTED_LOCALES only together with (1) a complete messages/<locale> set that passes the parity
 * test, (2) the widened locale CHECK constraints (separately authorised migration), and (3) any legal text it
 * carries being approved. Until then it is not selectable and the API rejects it, so no half-translated experience
 * can reach a user. See docs/architecture/builds/TENTASHIP/I18N_D01_LOCALE_PUBLICATION_RUNBOOK.md.
 */
export const APPROVED_ADDITIONAL_LOCALES = ['sw', 'lg', 'pt', 'de', 'it', 'hi', 'ur', 'tl', 'tr', 'zh', 'ha', 'yo'] as const;
export type ApprovedAdditionalLocale = (typeof APPROVED_ADDITIONAL_LOCALES)[number];

/** Right-to-left languages (published and approved). The document direction comes from here, never from a single-locale check. */
export const RTL_LOCALES: readonly string[] = ['ar', 'ur'];

export function isRtlLocale(locale: string | null | undefined): boolean {
  return !!locale && RTL_LOCALES.includes(locale);
}

export function textDirection(locale: string | null | undefined): 'rtl' | 'ltr' {
  return isRtlLocale(locale) ? 'rtl' : 'ltr';
}

/** Names in their own script, for the future switcher entries. Not shown until the language is published. */
export const APPROVED_ADDITIONAL_LOCALE_LABELS: Record<ApprovedAdditionalLocale, string> = {
  sw: 'Kiswahili',
  lg: 'Luganda',
  pt: 'Português',
  de: 'Deutsch',
  it: 'Italiano',
  hi: 'हिन्दी',
  ur: 'اردو',
  tl: 'Tagalog',
  tr: 'Türkçe',
  zh: '中文（普通话）',
  ha: 'Hausa',
  yo: 'Yorùbá',
};

export const DEFAULT_LOCALE: (typeof SUPPORTED_LOCALES)[number] = 'en';

/**
 * Matches businesses.defaultTimezone's DB default exactly (see
 * apps/api/src/db/schema/businesses.ts) -- the fallback every locale
 * resolution path (apps/web's i18n/request.ts, the customer dashboard
 * layout, the anonymous QR pages) uses when a business's own timezone
 * can't be resolved.
 */
export const DEFAULT_TIMEZONE = 'UTC';

export const localeSchema = z.enum(SUPPORTED_LOCALES);

export type Locale = z.infer<typeof localeSchema>;

/** Human-readable labels for the locale switcher (Block 3 settings UI, Block 4 dashboard shell). */
export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  ar: 'العربية',
};

/**
 * Narrows an arbitrary string -- typically a business's defaultLocale read
 * from an API response that is asserted, not runtime-validated (see
 * apps/web/src/lib/api-client.ts's parseEnvelope) -- to a supported Locale,
 * falling back to DEFAULT_LOCALE otherwise. The single shared check every
 * locale-resolution call site uses (apps/web's i18n/request.ts, the
 * customer dashboard layout, both anonymous QR pages) instead of each
 * re-deriving its own SUPPORTED_LOCALES.includes() guard.
 */
export function resolveSupportedLocale(candidate: string | null | undefined): Locale {
  if (candidate && (SUPPORTED_LOCALES as readonly string[]).includes(candidate)) {
    return candidate as Locale;
  }
  return DEFAULT_LOCALE;
}

/**
 * Customer language preference (customer + public surfaces). `null` means
 * "no saved choice": the web falls back to the locale cookie, then the
 * business default, then DEFAULT_LOCALE. Staff locale stays business-configured.
 */
export const customerLanguageSchema = z.object({ locale: localeSchema.nullable() });
export const updateCustomerLanguageSchema = z.object({ locale: localeSchema });

export type CustomerLanguageDto = z.infer<typeof customerLanguageSchema>;
export type UpdateCustomerLanguageInput = z.infer<typeof updateCustomerLanguageSchema>;
