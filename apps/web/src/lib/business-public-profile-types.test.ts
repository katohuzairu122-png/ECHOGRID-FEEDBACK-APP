import { describe, expect, it } from 'vitest';
import { missingMessageKey, PROFILE_STAGES } from './business-public-profile-types';
import en from '../../messages/en/dashboard.json';

describe('BP-01 owner publication stage (web contract)', () => {
  it('maps API field codes to owner-facing messages without exposing content', () => {
    expect(missingMessageKey('category')).toBe('category');
    expect(missingMessageKey('locations')).toBe('locations');
    expect(missingMessageKey('translations.default_locale')).toBe('name');
    expect(missingMessageKey('translations[0].displayName')).toBe('name');
    expect(missingMessageKey('translations[0].summary')).toBe('summary');
    expect(missingMessageKey('translations[0].description')).toBe('description');
    expect(missingMessageKey('websiteUrl')).toBe('other');
  });

  it('has an owner message for every stage and every missing-item key in the English catalogue', () => {
    const pp = en.publicProfile as unknown as Record<string, Record<string, string>>;
    for (const stage of PROFILE_STAGES) {
      expect(pp.stage?.[stage]).toBeTruthy();
      expect(pp.stageHelp?.[stage]).toBeTruthy();
    }
    for (const key of ['category', 'locations', 'name', 'summary', 'description', 'other']) expect(pp.missing?.[key]).toBeTruthy();
  });
});
