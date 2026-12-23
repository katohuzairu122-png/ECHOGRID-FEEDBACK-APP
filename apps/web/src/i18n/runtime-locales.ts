import {
  BATCH_2_DRAFT_LOCALES,
  INTENDED_UI_LOCALES,
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
} from '@echo-grid-feedback/shared-types/src/locale-registry';
import type { Locale } from '@echo-grid-feedback/shared-types/src/i18n-core';

export type DraftLocale = (typeof BATCH_2_DRAFT_LOCALES)[number];
export type RuntimeLocale = Locale | DraftLocale;
const draftLocales: ReadonlySet<string> = new Set(BATCH_2_DRAFT_LOCALES);
const stableLocales: ReadonlySet<string> = new Set(SUPPORTED_LOCALES);

export function isDraftLocale(value: string | null | undefined): value is DraftLocale {
  return typeof value === 'string' && draftLocales.has(value);
}

export function runtimeLocaleChoices(preview: boolean): readonly RuntimeLocale[] {
  return preview ? INTENDED_UI_LOCALES : SUPPORTED_LOCALES;
}

export function selectRuntimeLocale(value: string | null | undefined, preview: boolean): RuntimeLocale | null {
  if (typeof value === 'string' && stableLocales.has(value)) return value as Locale;
  return preview && isDraftLocale(value) ? value : null;
}

export function searchRuntimeLocales(choices: readonly RuntimeLocale[], query: string): readonly RuntimeLocale[] {
  // Keep accent-insensitive Latin search without removing distinguishing
  // vowel marks from scripts such as Bengali and Devanagari.
  const normalize = (input: string) => input.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').toLowerCase().trim();
  const term = normalize(query);
  if (!term) return choices;
  return choices.filter((locale) => {
    const { englishName, nativeName } = LOCALE_REGISTRY[locale];
    return [locale, englishName, nativeName].some((value) => normalize(value).includes(term));
  });
}
