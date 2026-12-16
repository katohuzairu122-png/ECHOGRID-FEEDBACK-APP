import { describe, expect, it } from 'vitest';
import { normalizeDiscoveryMode, parseDiscoveryCategories, parseDiscoveryItems, parseDiscoveryParticipation, parseDiscoveryPreferences } from './discovery-view';

const handle = 'A'.repeat(22);
const uuid = '11111111-1111-4111-8111-111111111111';

describe('discovery view parsers', () => {
  it('keeps only displayable reasons and hides ranking internals', () => {
    const items = parseDiscoveryItems({ items: [{ exposureId: uuid, profileHandle: handle, displayName: 'Cafe', summary: null, categoryName: 'Food', reasons: ['CATEGORY_MATCH', 'RECENTLY_SHOWN', 'DIVERSITY_ADJUSTED', 'NEWCOMER', 'X'] }] });
    expect(items[0]!.reasons).toEqual(['CATEGORY_MATCH', 'NEWCOMER']);
  });
  it('rejects malformed feeds and drops nameless items', () => {
    expect(() => parseDiscoveryItems(null)).toThrow();
    expect(() => parseDiscoveryItems({ items: [{ profileHandle: 'short', displayName: 'x', reasons: [] }] })).toThrow();
    expect(parseDiscoveryItems({ items: [{ profileHandle: handle, displayName: '', reasons: [] }] })).toEqual([]);
  });
  it('never exposes a business id even if the API sent one', () => {
    const item = parseDiscoveryItems({ items: [{ profileHandle: handle, displayName: 'A', businessId: uuid, reasons: [] }] })[0]!;
    expect(Object.keys(item)).not.toContain('businessId');
  });
  it('parses preferences defensively', () => {
    expect(parseDiscoveryPreferences({ countryCode: 'gb', city: '', interestCategoryIds: [uuid, 'nope'] })).toEqual({ countryCode: null, city: null, region: null, interestCategoryIds: [uuid] });
    expect(parseDiscoveryPreferences({ countryCode: 'GB', city: 'London', region: 'Greater London', interestCategoryIds: [] }).city).toBe('London');
  });
  it('parses categories and participation', () => {
    expect(parseDiscoveryCategories({ categories: [{ id: uuid, name: 'Food' }, { id: 'x', name: 'Bad' }] })).toEqual([{ id: uuid, name: 'Food' }]);
    expect(parseDiscoveryParticipation({ status: 'not_participating', eligible: false, problems: ['CATEGORY_MISSING', 'WHATEVER'], currentDisclosureVersion: 'v1' }).problems).toEqual(['CATEGORY_MISSING']);
    expect(() => parseDiscoveryParticipation({ status: 'weird' })).toThrow();
  });
  it('falls back to the Business mode for an unknown mode and never accepts b2b or prize modes for customers', () => {
    expect(normalizeDiscoveryMode('local')).toBe('local');
    for (const m of ['b2b', 'prize', undefined, '']) expect(normalizeDiscoveryMode(m)).toBe('business');
  });
});
