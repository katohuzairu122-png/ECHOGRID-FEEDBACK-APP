import type { RedemptionAvailability } from './redemption-schedule';
import type { CustomerProgrammeCardDto } from './loyalty-programme-card';
import type { LoyaltyProgramType } from './loyalty-programs';

/** Customer-owned, read-only discovery. No row here is a reservation or a redemption credential. */
export interface CustomerRewardWalletDto {
  businesses: RewardWalletBusiness[];
  hasMore: boolean;
}

export type RewardWalletOfferState = 'ready' | 'affordable' | 'locked' | 'expired' | 'unavailable';
export type RewardWalletCouponState = 'available' | 'issued' | 'reserved' | 'redeemed' | 'expired' | 'cancelled' | 'reversed' | 'unavailable';

export interface RewardWalletPlaces {
  scope: 'all' | 'restricted' | 'unavailable';
  branches: { name: string; address: string[] }[];
}

export interface RewardWalletOffer {
  id: string;
  name: string;
  description: string | null;
  pointsCost: number | null;
  state: RewardWalletOfferState;
  startsAt: string | null;
  expiresAt: string | null;
  places: RewardWalletPlaces;
  redemptionAvailability?: RedemptionAvailability;
}

export interface RewardWalletRecord {
  source: 'programme' | 'coupon' | 'points';
  state: RewardWalletCouponState;
  name: string | null;
  description: string | null;
  /** Historical points/campaign claims may predate programme linkage. Do not guess. */
  programmeType: LoyaltyProgramType | null;
  earnedAt: string | null;
  issuedAt: string | null;
  redeemedAt: string | null;
  expiresAt: string | null;
  /** Points already reserved or consumed, never a new deduction. */
  pointsUsed: number | null;
  places: RewardWalletPlaces;
  canVisit: boolean;
  redemptionAvailability?: RedemptionAvailability;
}

export interface RewardWalletBusiness {
  businessId: string;
  name: string | null;
  logoAssetId: string | null;
  points: number;
  canRedeem: boolean;
  redemptionAvailability?: RedemptionAvailability;
  businessAvailable: boolean;
  /** Explicitly published at business level; a branch's own operating hours are not inferred. */
  businessHours?: { day: string; closed: boolean; intervals: { open: string; close: string }[] }[];
  programme: CustomerProgrammeCardDto | null;
  previousProgrammes: {
    id: string;
    type: LoyaltyProgramType;
    name: string | null;
    /** The last recorded counters, if this programme held its own frozen progress. */
    snapshot?: CustomerProgrammeCardDto;
    frozenAt?: string;
  }[];
  tiers: { current: string | null; next: { name: string; minimum: number; remaining: number } | null } | null;
  offers: RewardWalletOffer[];
  records: RewardWalletRecord[];
  moreHistory: boolean;
}
