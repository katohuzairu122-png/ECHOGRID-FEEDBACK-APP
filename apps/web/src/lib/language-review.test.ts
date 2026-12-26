import { describe, expect, it } from 'vitest';
import { filterRows, isReviewableLocale, namespacesOf, pageOf, reviewRows, REVIEWABLE_LOCALES } from './language-review';

const en = { common: { save: 'Save', same: 'OK', list: ['One', 'Two'] }, legal: { terms: 'Terms text' }, auth: { 'bad-key': 'Hidden', login: 'Log in' } };
const hi = { common: { save: 'सहेजें', same: 'OK', list: ['एक', 'दो'] }, legal: { terms: 'शर्तें' }, auth: { 'bad-key': 'x', login: 'लॉग इन' } };

describe('language review rows', () => {
  const rows = reviewRows(en, hi);
  it('lists translated, differing, non-governing strings with valid keys only', () => {
    expect(rows.map((r) => r.key).sort()).toEqual(['auth.login', 'common.list.0', 'common.list.1', 'common.save']);
  });
  it('filters by namespace and text and paginates safely', () => {
    expect(namespacesOf(rows)).toEqual(['auth', 'common']);
    expect(filterRows(rows, 'सहेजें', '').map((r) => r.key)).toEqual(['common.save']);
    expect(filterRows(rows, '', 'auth')).toHaveLength(1);
    expect(pageOf(rows, 99).page).toBe(1);
    expect(pageOf(rows, -3).page).toBe(1);
  });
  it('reviews every interface locale except English', () => {
    expect(isReviewableLocale('hi')).toBe(true);
    expect(isReviewableLocale('en')).toBe(false);
    expect(isReviewableLocale('xx')).toBe(false);
    expect(REVIEWABLE_LOCALES).toHaveLength(15);
  });
});
