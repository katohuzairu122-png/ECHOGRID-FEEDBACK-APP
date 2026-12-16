import { describe, expect, it } from 'vitest';
import { composerStartLocale } from './composer-language';

describe('composerStartLocale (D-4)', () => {
  it('follows the explicit selection over the account language', () => {
    expect(composerStartLocale('fr', 'en', 'en')).toBe('fr');
    expect(composerStartLocale('ar', 'es', 'en')).toBe('ar');
  });
  it('falls back to the account language, then the resolved interface language', () => {
    expect(composerStartLocale(null, 'es', 'en')).toBe('es');
    expect(composerStartLocale(undefined, null, 'fr')).toBe('fr');
  });
  it('ignores values that are not content locales and never throws', () => {
    expect(composerStartLocale('zz', 'xx', 'en')).toBe('en');
    expect(composerStartLocale('hi', undefined, 'hi')).toBe('en');
  });
});
