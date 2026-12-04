import { describe, expect, it, vi } from 'vitest';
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

import { milestoneCardState, streakCardState } from '@echo-grid-feedback/shared-types';
describe('OD-37 milestone and streak card states', () => {
  const lad = (n: number) => [1, 2, 3].map((i) => ({ achieved: i <= n }));
  it('milestones', () => {
    expect(milestoneCardState({ current: '0', ladder: lad(0) }, false)).toBe('new');
    expect(milestoneCardState({ current: '7', ladder: lad(0) }, false)).toBe('in_progress');
    expect(milestoneCardState({ current: '7', ladder: lad(1) }, true)).toBe('reward_ready');
    expect(milestoneCardState({ current: '21', ladder: lad(3) }, false)).toBe('redeemed');
    expect(milestoneCardState({ current: '12.50 USD', ladder: lad(0) }, false)).toBe('in_progress');
  });
  it('streaks', () => {
    const v = (streak: number, completedStreaks = 0) => ({ streak, required: 6, completedStreaks });
    expect(streakCardState(v(0), false)).toBe('new');
    expect(streakCardState(v(3), false)).toBe('in_progress');
    expect(streakCardState(v(6), false)).toBe('reward_ready');
    expect(streakCardState(v(0), true)).toBe('reward_ready');
    expect(streakCardState(v(0, 1), false)).toBe('redeemed');
  });
  it('has the new messages in every language', () => {
    for (const [loc, m] of Object.entries({ en, es, fr, ar }) as [string, { customer: { businessDashboard: { programme: { milestones: Record<string, unknown>; streak: Record<string, unknown> } } } }][]) {
      const p = m.customer.businessDashboard.programme;
      for (const k of ['new', 'in_progress', 'reward_ready', 'redeemed']) {
        expect((p.milestones.state as Record<string, string>)[k], `${loc}:m:${k}`).toBeTruthy();
        expect((p.streak.state as Record<string, string>)[k], `${loc}:s:${k}`).toBeTruthy();
      }
      expect(p.milestones.count, loc).toBeTruthy();
      expect(p.milestones.next, loc).toBeTruthy();
    }
  });
});

import { missionsCardState, offpeakCardState } from '@echo-grid-feedback/shared-types';
describe('OD-37 missions and off-peak card states', () => {
  const ms = (...s: ('not_started' | 'active' | 'completed' | 'expired')[]) => ({ missions: s.map((status) => ({ status })) });
  it('missions', () => {
    expect(missionsCardState(ms('not_started', 'expired'), false)).toBe('new');
    expect(missionsCardState(ms('active', 'not_started'), false)).toBe('in_progress');
    expect(missionsCardState(ms('completed', 'not_started'), false)).toBe('in_progress');
    expect(missionsCardState(ms('completed', 'active'), true)).toBe('reward_ready');
    expect(missionsCardState(ms('completed', 'completed'), false)).toBe('redeemed');
  });
  it('off-peak has no progress: active or reward ready', () => {
    expect(offpeakCardState(false)).toBe('in_progress');
    expect(offpeakCardState(true)).toBe('reward_ready');
  });
  it('has the new messages in every language', () => {
    for (const [loc, m] of Object.entries({ en, es, fr, ar }) as [string, { customer: { businessDashboard: { programme: { missions: Record<string, unknown>; offpeak: Record<string, unknown> } } } }][]) {
      const p = m.customer.businessDashboard.programme;
      for (const k of ['new', 'in_progress', 'reward_ready', 'redeemed']) expect((p.missions.state as Record<string, string>)[k], `${loc}:${k}`).toBeTruthy();
      for (const k of ['in_progress', 'reward_ready']) expect((p.offpeak.state as Record<string, string>)[k], `${loc}:${k}`).toBeTruthy();
      expect(p.missions.count, loc).toBeTruthy();
      expect(p.offpeak.headline, loc).toBeTruthy();
    }
  });
});

import { programmeImages } from './customer-programme-card';

vi.mock('@/lib/actions/loyalty-customer', () => ({ loadCardQrAction: vi.fn(), refreshCustomerQrAction: vi.fn(), revokeCustomerQrAction: vi.fn() }));
describe('OD-37 customer card image URLs', () => {
  it('builds same-origin proxy URLs only for ready slots', () => {
    expect(programmeImages({ imageSlots: ['logo', 'product'] }, 'b1')).toEqual({ logo: '/loyalty/dashboard/b1/programme-media/logo', background: undefined, product: '/loyalty/dashboard/b1/programme-media/product', earnedStamp: undefined, unearnedStamp: undefined });
    expect(programmeImages({ imageSlots: ['earned_stamp', 'unearned_stamp'] }, 'b1')).toMatchObject({ earnedStamp: '/loyalty/dashboard/b1/programme-media/earned_stamp', unearnedStamp: '/loyalty/dashboard/b1/programme-media/unearned_stamp' });
    expect(programmeImages({}, 'b1')).toBeUndefined();
    expect(programmeImages({ imageSlots: [] }, 'b1')).toBeUndefined();
    expect(programmeImages({ imageSlots: ['logo'] }, undefined)).toBeUndefined();
  });
  it('has the asset-picker messages in every language', () => {
    for (const [loc, m] of Object.entries({ en, es, fr, ar }) as [string, { cardDesigner: { assets: Record<string, unknown> } }][]) {
      const a = m.cardDesigner.assets as { slots: Record<string, string>; kinds: Record<string, string>; errors: Record<string, string> };
      for (const k of ['logoAssetId', 'backgroundAssetId', 'productAssetId', 'earnedStampAssetId', 'unearnedStampAssetId']) expect(a.slots[k], `${loc}:${k}`).toBeTruthy();
      for (const k of ['card_logo', 'card_background', 'reward_image', 'card_stamp']) expect(a.kinds[k], `${loc}:${k}`).toBeTruthy();
      for (const k of ['NO_BUSINESS', 'UNAVAILABLE', 'INVALID', 'TOO_LARGE', 'NO_FILE', 'FAILED']) expect(a.errors[k], `${loc}:${k}`).toBeTruthy();
    }
  });
});
