import { describe, expect, it } from 'vitest';
import { pointsCardState, pointsTarget } from '@echo-grid-feedback/shared-types';
import en from '../../../messages/en/loyalty.json';
import es from '../../../messages/es/loyalty.json';
import fr from '../../../messages/fr/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';

const R = [{ name: 'Pastry', pointsCost: 250, status: 'active' }, { name: 'Coffee', pointsCost: 100, status: 'active' }, { name: 'Old', pointsCost: 50, status: 'archived' }, { name: 'Perk', pointsCost: null, status: 'active' }];

describe('OD-37 points card (LP-02 / LP-03)', () => {
  it('targets the cheapest unaffordable active reward, else the cheapest', () => {
    expect(pointsTarget(R, 0)).toEqual({ name: 'Coffee', target: 100, cheapest: 100 });
    expect(pointsTarget(R, 100)).toEqual({ name: 'Pastry', target: 250, cheapest: 100 });
    expect(pointsTarget(R, 999)).toEqual({ name: 'Coffee', target: 100, cheapest: 100 });
    expect(pointsTarget([], 5)).toBeNull();
  });
  it('derives state only from authoritative inputs', () => {
    const s = (points: number, cheapest: number | null, rewardWaiting = false, redeemedBefore = false) => pointsCardState({ points, cheapest, rewardWaiting, redeemedBefore });
    expect(s(0, 100)).toBe('new');
    expect(s(40, 100)).toBe('in_progress');
    expect(s(100, 100)).toBe('reward_ready');
    expect(s(0, 100, true)).toBe('reward_ready');
    expect(s(0, 100, false, true)).toBe('redeemed');
    expect(s(5, null)).toBe('in_progress');
  });
  it('is translated in every language', () => {
    for (const [loc, m] of Object.entries({ en, es, fr, ar }) as [string, { customer: { businessDashboard: { programme: { points: Record<string, unknown> & { state: Record<string, string> } } } } }][]) {
      const p = m.customer.businessDashboard.programme.points;
      for (const k of ['count', 'reward', 'rewardAll', 'figure']) expect(p[k], `${loc}:${k}`).toBeTruthy();
      for (const k of ['new', 'in_progress', 'reward_ready', 'redeemed']) expect(p.state[k], `${loc}:${k}`).toBeTruthy();
    }
  });
});

describe('points state with several rewards', () => {
  it('is reward-ready as soon as the cheapest reward is affordable, even while progress targets a dearer one', () => {
    expect(pointsCardState({ points: 120, cheapest: pointsTarget(R, 120)!.cheapest, rewardWaiting: false, redeemedBefore: false })).toBe('reward_ready');
  });
});
