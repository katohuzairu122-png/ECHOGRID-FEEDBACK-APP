import { QUALITY_APP_VERSION_PATTERN, QUALITY_TEXT_CATEGORIES, getReviewedLocaleRevision, BATCH_2_DRAFT_LOCALES, type PriorityLocale } from '@echo-grid-feedback/shared-types';

const KEY_PATTERN = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,8}$/;

/**
 * QUALITY-01 batch 3 / I18N-GOV-02D: the optional context a report may carry beyond route, language and device. Pure and server-derived: the catalogue revision comes from the
 * language registry (never from the form), the app version from the deployment's own variable, and the text identifier only for the wording categories and only when it has the
 * dotted-identifier shape (so free text cannot be smuggled through it). Anything that does not fit is omitted rather than rejected, so a report is never lost over its context.
 */
export function qualityContextExtras(input: { category: string; locale: string; translationKey: string; appVersion?: string | undefined }): {
  appVersion?: string; catalogueRevision?: string; translationKey?: string;
} {
  const out: { appVersion?: string; catalogueRevision?: string; translationKey?: string } = {};
  if (input.appVersion && QUALITY_APP_VERSION_PATTERN.test(input.appVersion)) out.appVersion = input.appVersion;
  if ((BATCH_2_DRAFT_LOCALES as readonly string[]).includes(input.locale)) {
    const revision = getReviewedLocaleRevision(input.locale as PriorityLocale);
    if (revision) out.catalogueRevision = revision;
  }
  const key = input.translationKey.trim();
  if ((QUALITY_TEXT_CATEGORIES as readonly string[]).includes(input.category) && key.length > 0 && key.length <= 160 && KEY_PATTERN.test(key)) out.translationKey = key;
  return out;
}
