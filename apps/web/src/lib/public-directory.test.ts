import { describe, expect, it } from 'vitest';
import { directoryQuery, hasDirectoryFilters, parseDirectoryFilters } from './public-directory';

describe('BP-02 directory filters', () => {
  it('keeps valid filters and normalises them', () => {
    expect(parseDirectoryFilters({ q: '  cafe ', category: 'Food_Drink', country: 'kw', city: ' Kuwait City ' }))
      .toEqual({ q: 'cafe', category: 'food_drink', country: 'KW', city: 'Kuwait City' });
  });
  it('drops malformed values and repeated parameters instead of forwarding them', () => {
    expect(parseDirectoryFilters({ q: ['a', 'b'], category: "x'; drop", country: 'KWT', city: 'y'.repeat(300) }))
      .toEqual({ q: '', category: '', country: '', city: 'y'.repeat(80) });
  });
  it('builds a stable query string and detects when any filter is active', () => {
    expect(directoryQuery({ q: 'a b', category: '', country: 'GB', city: '' }, 'en')).toBe('locale=en&q=a+b&country=GB');
    expect(hasDirectoryFilters({ q: '', category: '', country: '', city: '' })).toBe(false);
    expect(hasDirectoryFilters({ q: '', category: '', country: 'GB', city: '' })).toBe(true);
  });
});
