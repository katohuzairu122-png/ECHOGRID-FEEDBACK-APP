import { BATCH_2_DRAFT_LOCALES, type PriorityLocale } from './locale-registry';
import { classifyTranslation, type TranslationClass } from './translation-classification';

/** Client-safe part of the translation notice (no validation library): imported by browser code. Re-exported by translation-governance.ts. */
export const TRANSLATION_NOTICE_VERSION = 'draft-1';
export const TRANSLATION_NOTICE_CLASSES: readonly TranslationClass[] = ['AI_TRANSLATED', 'AI_VALIDATED', 'COMMUNITY_REVIEWED'];

/** The notice is owed for a released locale whose class is below PROFESSIONALLY_REVIEWED. Existing locales (en, es, fr, ar) never show it. */
export function translationNoticeApplies(locale: string): boolean {
  if (!(BATCH_2_DRAFT_LOCALES as readonly string[]).includes(locale)) return false;
  const c = classifyTranslation(locale as PriorityLocale);
  return c !== null && TRANSLATION_NOTICE_CLASSES.includes(c.class);
}
