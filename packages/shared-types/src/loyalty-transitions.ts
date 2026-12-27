import { LOYALTY_FAMILIES, familyAvailability, type LoyaltyFamily } from './loyalty-families';

/**
 * D12-MASTER-R01 (E, F): the rules for replacing a programme and for combining families, as PURE assessments. Nothing here changes data: the engine's single
 * active programme safeguard stays authoritative, and the ordinary Starter endpoint keeps refusing to displace an active programme. A real transition needs the
 * Owner, a stated policy for existing balances and an explicit acknowledgement, so it is a separate, later build (see D12_MASTER_R01_TRANSITIONS_AND_FAMILIES.md).
 */
export const TRANSITION_STEPS = ['assess', 'preview_impact', 'choose_balance_policy', 'owner_acknowledgement', 'schedule', 'activate_new', 'retire_old', 'notify', 'audit'] as const;
export type TransitionStep = (typeof TRANSITION_STEPS)[number];

/** What a transition may never do. */
export const TRANSITION_PROHIBITED = ['erase_balances', 'cancel_earned_rewards', 'silent_conversion', 'duplicate_issuance', 'displace_through_starter_endpoint'] as const;
export type TransitionProhibition = (typeof TRANSITION_PROHIBITED)[number];

/** What a transition always preserves. Existing entitlements stay redeemable under the terms they were earned under. */
export const TRANSITION_PRESERVES = ['balances', 'earned_rewards', 'obligations', 'history'] as const;

export interface TransitionAssessment {
  allowed: boolean;
  /** Why the transition cannot be performed through the ordinary flow; empty when it can. */
  blockers: ('SAME_PROGRAMME' | 'TARGET_NOT_AVAILABLE' | 'OWNER_ACKNOWLEDGEMENT_REQUIRED' | 'CONVERSION_POLICY_NOT_AUTHORISED')[];
  steps: readonly TransitionStep[];
  preserves: readonly (typeof TRANSITION_PRESERVES)[number][];
  prohibited: readonly TransitionProhibition[];
  /** Conversion of points between programmes is never automatic; a conversion policy needs separate authorisation. */
  conversion: 'none' | 'requires_authorisation';
}

export function assessTransition(input: { fromFamily: LoyaltyFamily; toFamily: LoyaltyFamily; sameProgramme?: boolean; outstandingPoints: number; activeRewards: number; ownerAcknowledged: boolean }): TransitionAssessment {
  const blockers: TransitionAssessment['blockers'] = [];
  if (input.sameProgramme) blockers.push('SAME_PROGRAMME');
  if (!familyAvailability(input.toFamily).available) blockers.push('TARGET_NOT_AVAILABLE');
  if (!input.ownerAcknowledged) blockers.push('OWNER_ACKNOWLEDGEMENT_REQUIRED');
  const hasObligations = input.outstandingPoints > 0 || input.activeRewards > 0;
  // Different families carry different balance meanings, so any obligation across families needs an authorised conversion policy; none exists yet.
  if (hasObligations && input.fromFamily !== input.toFamily) blockers.push('CONVERSION_POLICY_NOT_AUTHORISED');
  return {
    allowed: blockers.length === 0, blockers, steps: TRANSITION_STEPS, preserves: TRANSITION_PRESERVES, prohibited: TRANSITION_PROHIBITED,
    conversion: hasObligations && input.fromFamily !== input.toFamily ? 'requires_authorisation' : 'none',
  };
}

export interface CombinationAssessment { compatible: boolean; reason: 'SINGLE_ACTIVE_PROGRAMME' | 'NONE'; stacking: 'one_reward_per_redemption'; duplicateIssuance: 'refused' }

/** Combinations stay refused until a validated design exists: one active programme, one reward per redemption, and a purchase never earns twice. */
export function assessCombination(families: readonly LoyaltyFamily[]): CombinationAssessment {
  const distinct = new Set(families.filter((f) => (LOYALTY_FAMILIES as readonly string[]).includes(f)));
  return { compatible: distinct.size <= 1, reason: distinct.size <= 1 ? 'NONE' : 'SINGLE_ACTIVE_PROGRAMME', stacking: 'one_reward_per_redemption', duplicateIssuance: 'refused' };
}

/**
 * D12-MASTER-R02 (R03): the EXECUTABLE transition contract. A transition replaces the one active programme with a validated or paused one inside a single
 * database transaction. It never converts, erases or re-prices anything: balances, earned entitlements, unconfirmed redemptions and history are not touched. The impact is read
 * under the business lock and bound to the preview by a digest, so an Owner can only execute what they were shown.
 */
export const TRANSITION_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/;

export interface TransitionImpact {
  currentProgrammeId: string | null;
  currentType: string | null;
  currentVersion: number | null;
  targetProgrammeId: string;
  targetType: string;
  targetVersion: number;
  targetStatus: string;
  /** Sum of every member's points balance for the business. Preserved as is. */
  outstandingPoints: number;
  accountsWithBalance: number;
  /** Earned single-use entitlements not yet redeemed (any programme). Preserved under the terms they were earned. */
  availableEntitlements: number;
  /** Issued or requested redemptions not yet confirmed. Preserved. */
  unconfirmedRedemptions: number;
}

/** Stable text form of the impact. The server hashes it; only the exact previewed state can be executed. */
export function canonicalTransitionImpact(i: TransitionImpact): string {
  return JSON.stringify([
    i.currentProgrammeId, i.currentType, i.currentVersion, i.targetProgrammeId, i.targetType, i.targetVersion, i.targetStatus,
    i.outstandingPoints, i.accountsWithBalance, i.availableEntitlements, i.unconfirmedRedemptions,
  ]);
}

export type TransitionEligibilityReason = 'NO_ACTIVE_PROGRAMME' | 'TARGET_ALREADY_ACTIVE' | 'TARGET_STATUS_NOT_ACTIVATABLE' | 'TARGET_TYPE_UNAVAILABLE';

/** Programme-level eligibility only (no data access). The caller supplies the facts it read under lock. */
export function transitionEligibility(input: { hasActive: boolean; targetIsActive: boolean; targetStatus: string; targetAvailable: boolean }): TransitionEligibilityReason[] {
  const reasons: TransitionEligibilityReason[] = [];
  if (!input.hasActive) reasons.push('NO_ACTIVE_PROGRAMME');
  if (input.targetIsActive) reasons.push('TARGET_ALREADY_ACTIVE');
  if (!['validated', 'inactive'].includes(input.targetStatus)) reasons.push('TARGET_STATUS_NOT_ACTIVATABLE');
  if (!input.targetAvailable) reasons.push('TARGET_TYPE_UNAVAILABLE');
  return reasons;
}
