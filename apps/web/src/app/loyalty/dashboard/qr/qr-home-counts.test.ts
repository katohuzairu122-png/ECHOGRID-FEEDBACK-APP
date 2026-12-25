import { describe, expect, it } from 'vitest';
import type { CustomerRewardWalletDto, RewardWalletBusiness, RewardWalletRecord } from '@echo-grid-feedback/shared-types';
import { qrHomeCounts } from './qr-home-counts';

const places: RewardWalletRecord['places'] = { scope: 'all', branches: [] };
const record = (source: 'programme' | 'coupon' | 'points', state: 'available' | 'issued' | 'redeemed' | 'expired', canVisit = false): RewardWalletRecord => ({
  source, state, name: null, description: null, programmeType: null, earnedAt: null, issuedAt: null, redeemedAt: null, expiresAt: null,
  pointsUsed: null, places, canVisit,
});
const business = (partial: Partial<RewardWalletBusiness>): RewardWalletBusiness => ({
  businessId: 'b', name: 'B', logoAssetId: null, points: 0, canRedeem: true, businessAvailable: true, programme: null,
  previousProgrammes: [], tiers: null, offers: [], records: [], moreHistory: false, ...partial,
} as RewardWalletBusiness);

describe('My QR home counters', () => {
  it('counts memberships, ready rewards and usable coupons from the wallet only', () => {
    const wallet: CustomerRewardWalletDto = {
      hasMore: false,
      businesses: [
        business({ records: [record('coupon', 'available'), record('coupon', 'redeemed'), record('programme', 'issued', true)] }),
        business({ businessId: 'c', records: [record('coupon', 'issued'), record('coupon', 'expired')] }),
      ],
    };
    expect(qrHomeCounts(wallet)).toEqual({ memberships: 2, rewards: 1, coupons: 2, partial: false });
  });

  it('marks the figures as lower bounds when the wallet has more pages, and shows an empty wallet as real zeros', () => {
    expect(qrHomeCounts({ hasMore: true, businesses: [business({})] }).partial).toBe(true);
    expect(qrHomeCounts({ hasMore: false, businesses: [] })).toEqual({ memberships: 0, rewards: 0, coupons: 0, partial: false });
  });
});
