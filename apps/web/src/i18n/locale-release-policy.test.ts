import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATCH_2_DRAFT_LOCALES, EXISTING_UI_LOCALES, INTENDED_UI_LOCALES, SUPPORTED_LOCALES, customerLanguageSchema, isLocaleReleaseApproved, localeSchema,
  getReviewedLocaleRevision, resolveExistingContentLocale, storedInterfaceLocaleSchema, updateBusinessSchema, updateCustomerLanguageSchema,
} from '@echo-grid-feedback/shared-types';

describe('per-language release gate', () => {
  it('requires matching catalogue evidence, named qualified review and explicit owner activation', () => {
    const revision = 'sha256:' + 'a'.repeat(64);
    const technical = { revision, evidence: 'synthetic test report' };
    const linguistic = { revision, reviewer: 'Synthetic qualified reviewer', evidence: 'synthetic review record' };
    const owner = { revision, authorization: 'synthetic owner approval record', active: true };
    expect(isLocaleReleaseApproved({ revision, technical, linguistic, owner })).toBe(true);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...linguistic, reviewer: ' ' }, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...linguistic, revision: 'stale' }, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic, owner: { ...owner, active: false } })).toBe(false);
    expect(isLocaleReleaseApproved({ technical, linguistic, owner })).toBe(false);
  });

  it.each(BATCH_2_DRAFT_LOCALES)('locks any %s activation to the exact reviewed catalogue files', (locale) => {
    const reviewed = getReviewedLocaleRevision(locale);
    if (!SUPPORTED_LOCALES.includes(locale)) {
      expect(reviewed).toBeNull();
      return;
    }
    const web = resolve(__dirname, '../..');
    const messagePaths = readdirSync(resolve(web, 'messages/en')).filter((name) => name.endsWith('.json')).sort()
      .map((name) => 'messages/en/' + name);
    const paths = [
      ...messagePaths,
      'localization-drafts/batch-2-entry/' + locale + '.json',
      'localization-drafts/batch-2-claude/' + locale + '.json',
      'src/i18n/draft-messages.ts',
    ];
    const hash = createHash('sha256');
    for (const path of paths) {
      const bytes = readFileSync(resolve(web, path));
      hash.update(path + '\0' + bytes.length + '\0').update(bytes);
    }
    expect(getReviewedLocaleRevision(locale)).toBe('sha256:' + hash.digest('hex'));
  });

  it('reads known persisted tags but rejects new writes before activation; content domains stay separate', () => {
    expect(INTENDED_UI_LOCALES).toHaveLength(16);
    expect(SUPPORTED_LOCALES.slice(0, EXISTING_UI_LOCALES.length)).toEqual(EXISTING_UI_LOCALES);
    expect(SUPPORTED_LOCALES).toEqual(INTENDED_UI_LOCALES.filter(locale =>
      (EXISTING_UI_LOCALES as readonly string[]).includes(locale) ||
      (BATCH_2_DRAFT_LOCALES as readonly string[]).includes(locale) && getReviewedLocaleRevision(locale as (typeof BATCH_2_DRAFT_LOCALES)[number]) !== null,
    ));
    for (const locale of INTENDED_UI_LOCALES) {
      expect(storedInterfaceLocaleSchema.parse(locale)).toBe(locale);
      expect(customerLanguageSchema.parse({ locale })).toEqual({ locale });
      const expected = SUPPORTED_LOCALES.includes(locale);
      expect(localeSchema.safeParse(locale).success).toBe(expected);
      expect(updateCustomerLanguageSchema.safeParse({ locale }).success).toBe(expected);
      expect(updateBusinessSchema.safeParse({ defaultLocale: locale }).success).toBe(expected);
      expect(resolveExistingContentLocale(locale)).toBe((EXISTING_UI_LOCALES as readonly string[]).includes(locale) ? locale : 'en');
    }
    for (const raw of ['zh', 'tl', 'ja', 'de-DE', 'AR', '../fr', 'constructor']) {
      expect(storedInterfaceLocaleSchema.safeParse(raw).success).toBe(false);
    }
  });
});
