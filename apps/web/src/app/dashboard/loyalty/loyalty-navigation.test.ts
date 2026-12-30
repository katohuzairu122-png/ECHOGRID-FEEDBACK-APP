import { describe, expect, it } from 'vitest';
import { activeLoyaltyHref, groupLoyaltyNavigation, relocatedLoyaltyEntries, RELOCATED_LOYALTY_KEYS, type LoyaltyEntry } from './loyalty-navigation';
const keys = ['accounts', 'customers', 'segments', 'programme', 'card', 'automation', 'kiosks', 'integrations', 'communications', 'analytics', 'tiers', 'rewards', 'purchases', 'redeem', 'customerQr', 'settlements', 'settings'] as const;
const all: LoyaltyEntry[] = keys.map((key) => ({ key, href: key === 'settlements' ? '/dashboard/settlements' : '/dashboard/loyalty/' + (key === 'customerQr' ? 'scan' : key) }));
describe('TPAS-07 grouped Loyalty navigation', () => {
  it('has exactly five owner sections; preserves every old route in its section, business menu, or Serve Customers', () => {
    const groups = groupLoyaltyNavigation(all, true);
    expect(groups.map((group) => group.key)).toEqual(['sectionOverview', 'sectionProgrammes', 'sectionMembers', 'sectionCardsRewards', 'sectionActivity']);
    const retained = [...groups.flatMap((group) => group.entries), ...relocatedLoyaltyEntries(all), ...all.filter((entry) => entry.key === 'customerQr')];
    expect(retained.map((entry) => entry.href).sort()).toEqual(all.map((entry) => entry.href).sort());
    expect(relocatedLoyaltyEntries(all).map((entry) => entry.key).sort()).toEqual([...RELOCATED_LOYALTY_KEYS].sort());
  });
  it('keeps child and legacy route matches inside the active group, excludes relocated paths', () => {
    const groups = groupLoyaltyNavigation(all, true);
    expect(activeLoyaltyHref('/dashboard/loyalty', groups)).toBe('/dashboard/loyalty');
    expect(activeLoyaltyHref('/dashboard/loyalty/overview', groups)).toBe('/dashboard/loyalty');
    expect(activeLoyaltyHref('/dashboard/loyalty/rewards/r-1', groups)).toBe('/dashboard/loyalty/card');
    expect(activeLoyaltyHref('/dashboard/loyalty/starter', groups)).toBe('/dashboard/loyalty/programme');
    expect(activeLoyaltyHref('/dashboard/settlements', groups)).toBe('/dashboard/loyalty/purchases');
    expect(activeLoyaltyHref('/dashboard/loyalty/communications', groups)).toBeUndefined();
    expect(activeLoyaltyHref('/dashboard/loyalty/rewards-export', groups)).toBeUndefined();
    expect(activeLoyaltyHref('/dashboard/loyalty/scan', groups)).toBeUndefined();
  });
  it('does not grant unseen children or create empty destinations for restricted or unconfirmed access', () => {
    expect(groupLoyaltyNavigation([], false)).toEqual([]);
    const groups = groupLoyaltyNavigation(all.filter((entry) => entry.key === 'accounts'), true);
    expect(groups.map((group) => group.href)).toEqual(['/dashboard/loyalty', '/dashboard/loyalty/accounts']);
    expect(groups.flatMap((group) => group.entries).map((entry) => entry.key)).toEqual(['accounts']);
  });
});
