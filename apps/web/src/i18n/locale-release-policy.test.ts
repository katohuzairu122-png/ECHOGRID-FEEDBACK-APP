import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATCH_2_DRAFT_LOCALES, EXISTING_UI_LOCALES, INTENDED_UI_LOCALES, LOCALE_REGISTRY, SUPPORTED_LOCALES, customerLanguageSchema, isLocaleReleaseApproved, localeSchema,
  getReviewedLocaleRevision, resolveExistingContentLocale, storedInterfaceLocaleSchema, updateBusinessSchema, updateCustomerLanguageSchema,
  OWNER_UNREVIEWED_WAIVER, isLocaleLinguisticallyReviewed, isOwnerActivatedUnreviewed,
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

  it('accepts an explicit Owner waiver only as a recorded unreviewed activation, never as a review', () => {
    const revision = 'sha256:' + 'b'.repeat(64);
    const technical = { revision, evidence: 'synthetic test report' };
    const owner = { revision, authorization: 'synthetic owner decision', active: true };
    const waiver = { revision, waiver: OWNER_UNREVIEWED_WAIVER, evidence: 'Unreviewed AI draft' };
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: waiver, owner })).toBe(true);
    expect(isLocaleLinguisticallyReviewed({ revision, technical, linguistic: waiver, owner })).toBe(false);
    expect(isLocaleLinguisticallyReviewed({ revision, technical, linguistic: { revision, reviewer: 'Synthetic qualified reviewer', evidence: 'synthetic review record' }, owner })).toBe(true);
    // Every other release condition still applies to a waiver.
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: waiver })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: waiver, owner: { ...owner, active: false } })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: waiver, owner: { ...owner, authorization: ' ' } })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, linguistic: waiver, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...waiver, revision: 'stale' }, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...waiver, evidence: '' }, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...waiver, waiver: 'reviewed' } as never, owner })).toBe(false);
    expect(isLocaleReleaseApproved({ revision, technical, linguistic: { ...waiver, reviewer: 'Someone' } as never, owner })).toBe(false);
  });

  it('records all twelve priority languages as Owner-activated unreviewed drafts while the four existing ones stay unchanged', () => {
    for (const locale of BATCH_2_DRAFT_LOCALES) {
      expect(LOCALE_REGISTRY[locale]).toMatchObject({ available: true, readiness: 'owner-activated-unreviewed' });
      expect(isOwnerActivatedUnreviewed(locale)).toBe(true);
    }
    for (const locale of EXISTING_UI_LOCALES) expect(LOCALE_REGISTRY[locale]).toMatchObject({ available: true, readiness: 'existing' });
    expect(SUPPORTED_LOCALES).toEqual(INTENDED_UI_LOCALES);
  });

  it('allows preference saves for every activated language and still rejects unreleased or invalid tags', () => {
    for (const locale of INTENDED_UI_LOCALES) {
      expect(updateCustomerLanguageSchema.safeParse({ locale }).success).toBe(true);
      expect(updateBusinessSchema.safeParse({ defaultLocale: locale }).success).toBe(true);
      expect(localeSchema.safeParse(locale).success).toBe(true);
    }
    for (const raw of ['ja', 'zh-Hant', 'it', 'ko', 'zh', 'tl', 'de-DE', 'UR', '../hi', 'constructor', '']) {
      expect(updateCustomerLanguageSchema.safeParse({ locale: raw }).success).toBe(false);
      expect(updateBusinessSchema.safeParse({ defaultLocale: raw }).success).toBe(false);
      expect(localeSchema.safeParse(raw).success).toBe(false);
    }
  });

  it('keeps legal and Community content on the four existing locales after activation', () => {
    for (const locale of BATCH_2_DRAFT_LOCALES) expect(resolveExistingContentLocale(locale)).toBe('en');
    for (const locale of EXISTING_UI_LOCALES) expect(resolveExistingContentLocale(locale)).toBe(locale);
  });

  it.each(BATCH_2_DRAFT_LOCALES)('locks any %s activation to the exact reviewed catalogue files', (locale) => {
    // Inactive records may be retained for audit and rollback; only active
    // approvals must match the current reviewed bytes.
    if (!SUPPORTED_LOCALES.includes(locale)) return;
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
    expect(SUPPORTED_LOCALES).toEqual(INTENDED_UI_LOCALES.filter(locale => LOCALE_REGISTRY[locale].available));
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
