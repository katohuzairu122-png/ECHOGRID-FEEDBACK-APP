import type { CustomerRewardWalletDto, RewardWalletBusiness } from '@echo-grid-feedback/shared-types';

/** GCLAP-01: the three My QR home counters, derived only from the authoritative reward wallet. */
export interface QrHomeCounts {
  memberships: number;
  rewards: number;
  coupons: number;
  /** The wallet is paged: when more businesses exist the figures are lower bounds and are shown with a plus sign. */
  partial: boolean;
}

const readyReward = (entry: RewardWalletBusiness) =>
  entry.offers.filter((offer) => offer.state === 'ready').length + entry.records.filter((record) => record.canVisit).length;
const usableCoupons = (entry: RewardWalletBusiness) =>
  entry.records.filter((record) => record.source === 'coupon' && (record.state === 'available' || record.state === 'issued')).length;

export function qrHomeCounts(wallet: CustomerRewardWalletDto): QrHomeCounts {
  return {
    memberships: wallet.businesses.length,
    rewards: wallet.businesses.reduce((sum, entry) => sum + readyReward(entry), 0),
    coupons: wallet.businesses.reduce((sum, entry) => sum + usableCoupons(entry), 0),
    partial: wallet.hasMore,
  };
}
