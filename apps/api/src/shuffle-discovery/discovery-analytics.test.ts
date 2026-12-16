import { describe, expect, it } from 'vitest';
import { normalizeDiscoveryRange, summarizeAdvanced, summarizeBasic, type RawDiscoveryCounts } from './discovery-analytics';

const raw = (over: Partial<RawDiscoveryCounts> = {}): RawDiscoveryCounts => ({ reach: 40, impressions: 90, openedCustomers: 12, followedCustomers: 10, byMode: { business: 30, local: 11, interest: 4, network: 0, b2b: 0 }, ...over });

describe('R08 small-group suppression', () => {
  it('shows a group at or above the minimum and hides everything below it', () => {
    expect(summarizeBasic(raw(), 30, 10)).toMatchObject({ reach: { state: 'shown', value: 40 }, impressions: { state: 'shown', value: 90 } });
    const hidden = summarizeBasic(raw({ reach: 9 }), 30, 10);
    expect(hidden.reach).toEqual({ state: 'suppressed' });
    expect(hidden.impressions).toEqual({ state: 'suppressed' });
    expect(JSON.stringify(hidden)).not.toContain('"value":9');
    expect(JSON.stringify(hidden)).not.toContain('"value":90');
  });
  it('suppresses each secondary figure on its own so a small subgroup cannot be inferred', () => {
    const a = summarizeAdvanced(raw({ openedCustomers: 3, followedCustomers: 10 }), 30, 10);
    expect(a.opened).toEqual({ state: 'suppressed' });
    expect(a.followed).toEqual({ state: 'shown', value: 10 });
    expect(a.followRatePercent).toEqual({ state: 'shown', value: 25 });
    expect(a.byMode.local).toEqual({ state: 'shown', value: 11 });
    expect(a.byMode.interest).toEqual({ state: 'suppressed' });
    expect(a.byMode.network).toEqual({ state: 'suppressed' });
  });
  it('hides the follow rate when the follow group is small and everything when reach is small', () => {
    expect(summarizeAdvanced(raw({ followedCustomers: 2 }), 30, 10).followRatePercent).toEqual({ state: 'suppressed' });
    const none = summarizeAdvanced(raw({ reach: 5, openedCustomers: 5, followedCustomers: 5 }), 7, 10);
    for (const f of [none.reach, none.impressions, none.opened, none.followed, none.followRatePercent, ...Object.values(none.byMode)]) expect(f).toEqual({ state: 'suppressed' });
  });
  it('accepts only the 7, 30 and 90 day ranges', () => {
    expect([7, 30, 90, 365, 'x', undefined].map(normalizeDiscoveryRange)).toEqual([7, 30, 90, 30, 30, 30]);
  });
  it('carries no customer-level data in its shape', () => {
    expect(Object.keys(summarizeAdvanced(raw(), 30, 10)).sort()).toEqual(['byMode', 'conversionWindowDays', 'followRatePercent', 'followed', 'impressions', 'minimumGroupSize', 'opened', 'rangeDays', 'reach']);
  });
});
