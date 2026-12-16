import { describe, expect, it } from 'vitest';
import { normalizeAnalyticsRange, normalizeDiscoveryMode, parseDiscoveryAnalytics, parseDiscoveryCategories, parseDiscoveryItems, parseDiscoveryParticipation, parseDiscoveryPreferences } from './discovery-view';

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

describe('discovery analytics parser', () => {
  const shown = (value: number) => ({ state: 'shown', value });
  it('treats malformed or negative figures as suppressed', () => {
    const a = parseDiscoveryAnalytics({ rangeDays: 30, minimumGroupSize: 10, reach: shown(40), impressions: { state: 'shown', value: -1 } }, null);
    expect(a.reach).toEqual({ state: 'shown', value: 40 });
    expect(a.impressions).toEqual({ state: 'suppressed' });
    expect(a.advanced).toBeNull();
  });
  it('parses the advanced view and fails closed per mode', () => {
    const a = parseDiscoveryAnalytics({ rangeDays: 7, minimumGroupSize: 10, reach: shown(12), impressions: shown(20) },
      { opened: shown(10), followed: shown(10), followRatePercent: shown(83), conversionWindowDays: 7, byMode: { business: shown(12), local: { state: 'suppressed' } } });
    expect(a.advanced?.followRatePercent).toEqual(shown(83));
    expect(a.advanced?.byMode.business).toEqual(shown(12));
    expect(a.advanced?.byMode.b2b).toEqual({ state: 'suppressed' });
  });
  it('rejects a payload without a range and maps the range parameter safely', () => {
    expect(() => parseDiscoveryAnalytics({}, null)).toThrow();
    expect(['7', '90', '30', 'x', undefined].map(normalizeAnalyticsRange)).toEqual([7, 90, 30, 30, 30]);
  });
});
