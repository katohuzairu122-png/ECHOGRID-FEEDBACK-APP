import { z } from 'zod';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from './locale-registry';
import type { Locale } from './i18n-core';

export * from './locale-registry';
export * from './translation-classification';
export * from './i18n-core';

// Reading or rolling back must tolerate any stored approved-scope value. Only
// active choices may be written. Never reuse this schema for legal/content locales.
export const storedInterfaceLocaleSchema = z.enum(INTENDED_UI_LOCALES);
export const localeSchema = storedInterfaceLocaleSchema.refine((code) => LOCALE_REGISTRY[code].available, {
  message: 'This interface language is not available.',
});

/**
 * Customer language preference (customer + public surfaces). `null` means
 * "no saved choice": the web falls back to the locale cookie, then the
 * business default, then DEFAULT_LOCALE. Staff locale stays business-configured.
 */
export const customerLanguageSchema = z.object({ locale: storedInterfaceLocaleSchema.nullable() });
export const updateCustomerLanguageSchema = z.object({ locale: localeSchema });

export type CustomerLanguageDto = z.infer<typeof customerLanguageSchema>;
export type UpdateCustomerLanguageInput = z.infer<typeof updateCustomerLanguageSchema>;
export type { Locale };
