import { describe, expect, it } from 'vitest';
import { ISO_COUNTRY_CODES, countryOptions } from './countries';

describe('international country options (B2B-ACTIVATION-01)', () => {
  it('lists every ISO 3166-1 alpha-2 code once', () => {
    expect(ISO_COUNTRY_CODES).toHaveLength(249);
    expect(new Set(ISO_COUNTRY_CODES).size).toBe(249);
    expect(ISO_COUNTRY_CODES.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
  });
  it('names countries in the reader locale and sorts by that name', () => {
    const en = countryOptions('en');
    expect(en.find((o) => o.code === 'UG')?.name).toBe('Uganda');
    expect(countryOptions('fr').find((o) => o.code === 'DE')?.name).toBe('Allemagne');
    const names = en.map((o) => o.name);
    expect(names).toEqual([...names].sort(new Intl.Collator('en').compare));
  });
  it('falls back safely for an unknown locale tag', () => {
    expect(countryOptions('not a locale!').length).toBe(249);
  });
});
