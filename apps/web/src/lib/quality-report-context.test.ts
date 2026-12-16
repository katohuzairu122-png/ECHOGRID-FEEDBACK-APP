import { describe, expect, it } from 'vitest';
import { getReviewedLocaleRevision } from '@echo-grid-feedback/shared-types';
import { qualityContextExtras } from './quality-report-context';

const base = { category: 'WRONG_TRANSLATION', locale: 'de', translationKey: '', appVersion: undefined };

describe('qualityContextExtras', () => {
  it('derives the catalogue revision from the language registry for the drafted languages only', () => {
    expect(qualityContextExtras(base).catalogueRevision).toBe(getReviewedLocaleRevision('de'));
    expect(qualityContextExtras({ ...base, locale: 'en' }).catalogueRevision).toBeUndefined();
    expect(qualityContextExtras({ ...base, locale: 'xx' }).catalogueRevision).toBeUndefined();
  });
  it('keeps the text identifier only for wording categories and only in dotted-identifier shape', () => {
    expect(qualityContextExtras({ ...base, translationKey: ' common.reportIssue.title ' }).translationKey).toBe('common.reportIssue.title');
    expect(qualityContextExtras({ ...base, category: 'SPELLING_ERROR', translationKey: 'a.b' }).translationKey).toBe('a.b');
    expect(qualityContextExtras({ ...base, category: 'SLOW_OR_ERROR', translationKey: 'a.b' }).translationKey).toBeUndefined();
    for (const bad of ['plain', 'has space.x', 'a.b c', 'jane@example.com', 'a..b', '.a.b', `a.${'b'.repeat(200)}`]) {
      expect(qualityContextExtras({ ...base, translationKey: bad }).translationKey).toBeUndefined();
    }
  });
  it('accepts only a well-formed app version', () => {
    expect(qualityContextExtras({ ...base, appVersion: '1.4.2+build.7' }).appVersion).toBe('1.4.2+build.7');
    for (const bad of ['', 'x y', 'a'.repeat(33), '<script>']) expect(qualityContextExtras({ ...base, appVersion: bad }).appVersion).toBeUndefined();
  });
});
