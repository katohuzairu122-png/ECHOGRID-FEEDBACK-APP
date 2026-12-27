import { z } from 'zod';

/**
 * D12-MASTER-R02: the pure rules behind the four restricted loyalty family runtimes (Referral, Cashback, Subscription, Coalition). Locale-neutral and free of I/O so
 * the API services and the tests share ONE definition. Nothing here moves funds: cashback is a non-withdrawable merchant-funded store-credit ledger, subscriptions
 * use an isolated payment adapter (synthetic only until approved), and a coalition only records consent and auditable liability allocation.
 */
export const RESTRICTED_FAMILIES = ['referral', 'cashback', 'subscription', 'coalition'] as const;
export type RestrictedFamily = (typeof RESTRICTED_FAMILIES)[number];

/** Merchant acceptance wording version for a restricted family; the merchant funds 100% and Tentaship funds nothing. Wording is shown verbatim, never paraphrased. */
export const FAMILY_FUNDING_ACCEPTANCE_VERSION = 'tentaship-restricted-family-merchant-funded-v1';
export const FAMILY_FUNDING_ACCEPTANCE_WORDING =
  'Your business funds every reward, credit or benefit this programme issues. Tentaship does not fund, reimburse or guarantee them, and no money moves through Tentaship. Review the rules and your potential liability before activating.';

// ---- Referral -------------------------------------------------------------
export const REFERRAL_STATUSES = ['invited', 'attributed', 'qualified', 'rewarded', 'rejected'] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];
export const referralConfigSchema = z.strictObject({
  rewardPointsReferrer: z.number().int().min(1).max(100_000),
  rewardPointsInvitee: z.number().int().min(0).max(100_000).default(0),
  /** The invitee's first qualifying purchase must reach this amount (minor units). 0 = any purchase. */
  minQualifyingSpendMinor: z.number().int().min(0).max(100_000_000).default(0),
  /** Liability limit: the most referral rewards one referrer can ever receive from this business. */
  maxRewardsPerReferrer: z.number().int().min(1).max(1_000).default(10),
  /** The invitee must qualify within this many days of attribution. */
  qualifyWindowDays: z.number().int().min(1).max(365).default(30),
});
export type ReferralConfig = z.infer<typeof referralConfigSchema>;

export type AttributionRefusal = 'SELF_REFERRAL' | 'INVITEE_ALREADY_MEMBER' | 'INVITEE_ALREADY_ATTRIBUTED' | 'REFERRER_NOT_MEMBER' | 'REFERRER_LIMIT_REACHED' | 'SAME_PERSON_ACCOUNT';
export function evaluateAttribution(input: {
  referrerCustomerId: string; inviteeCustomerId: string; referrerIsMember: boolean; inviteeHadActivityBeforeInvite: boolean;
  inviteeAlreadyAttributed: boolean; referrerRewardsSoFar: number; maxRewardsPerReferrer: number; sameVerifiedIdentity?: boolean;
}): { ok: true } | { ok: false; reason: AttributionRefusal } {
  if (input.referrerCustomerId === input.inviteeCustomerId) return { ok: false, reason: 'SELF_REFERRAL' };
  if (input.sameVerifiedIdentity) return { ok: false, reason: 'SAME_PERSON_ACCOUNT' };
  if (!input.referrerIsMember) return { ok: false, reason: 'REFERRER_NOT_MEMBER' };
  if (input.inviteeAlreadyAttributed) return { ok: false, reason: 'INVITEE_ALREADY_ATTRIBUTED' };
  if (input.inviteeHadActivityBeforeInvite) return { ok: false, reason: 'INVITEE_ALREADY_MEMBER' };
  if (input.referrerRewardsSoFar >= input.maxRewardsPerReferrer) return { ok: false, reason: 'REFERRER_LIMIT_REACHED' };
  return { ok: true };
}
export function referralQualifies(config: ReferralConfig, input: { purchaseMinor: number; attributedAt: Date; now: Date }): boolean {
  const deadline = input.attributedAt.getTime() + config.qualifyWindowDays * 86_400_000;
  return input.now.getTime() <= deadline && input.purchaseMinor >= Math.max(1, config.minQualifyingSpendMinor);
}

// ---- Cashback -------------------------------------------------------------
export const CASHBACK_ENTRY_TYPES = ['accrual', 'redemption', 'reversal'] as const;
export type CashbackEntryType = (typeof CASHBACK_ENTRY_TYPES)[number];
export const cashbackConfigSchema = z.strictObject({
  /** Basis points of the purchase (100 = 1%). Capped at 20% so a typing slip cannot create a huge liability. */
  rateBps: z.number().int().min(1).max(2_000),
  minPurchaseMinor: z.number().int().min(0).max(100_000_000).default(0),
  perPurchaseCapMinor: z.number().int().min(1).max(100_000_000).optional(),
});
export type CashbackConfig = z.infer<typeof cashbackConfigSchema>;
export function computeCashbackMinor(purchaseMinor: number, config: CashbackConfig): number {
  if (!Number.isInteger(purchaseMinor) || purchaseMinor <= 0 || purchaseMinor < config.minPurchaseMinor) return 0;
  const raw = Math.floor((purchaseMinor * config.rateBps) / 10_000);
  return config.perPurchaseCapMinor !== undefined ? Math.min(raw, config.perPurchaseCapMinor) : raw;
}

// ---- Subscription ---------------------------------------------------------
export const MEMBERSHIP_SUBSCRIPTION_STATUSES = ['pending', 'active', 'past_due', 'cancelled', 'expired'] as const;
export type MembershipSubscriptionStatus = (typeof MEMBERSHIP_SUBSCRIPTION_STATUSES)[number];
export type MembershipSubscriptionEvent = 'payment_confirmed' | 'payment_failed' | 'cancel' | 'period_end' | 'renew_confirmed';
const MEMBERSHIP_TRANSITIONS: Record<MembershipSubscriptionStatus, Partial<Record<MembershipSubscriptionEvent, MembershipSubscriptionStatus>>> = {
  pending: { payment_confirmed: 'active', payment_failed: 'cancelled', cancel: 'cancelled' },
  active: { payment_failed: 'past_due', cancel: 'cancelled', period_end: 'expired', renew_confirmed: 'active' },
  past_due: { renew_confirmed: 'active', cancel: 'cancelled', period_end: 'expired' },
  cancelled: {},
  expired: { renew_confirmed: 'active' },
};
export function nextMembershipSubscriptionStatus(status: MembershipSubscriptionStatus, event: MembershipSubscriptionEvent): MembershipSubscriptionStatus | null {
  return MEMBERSHIP_TRANSITIONS[status][event] ?? null;
}
export const membershipPlanSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  priceMinor: z.number().int().min(0).max(100_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  intervalDays: z.number().int().min(1).max(366),
  /** Benefit labels shown to the member (text only; no rule or money field). */
  benefits: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
});
export type MembershipPlanInput = z.infer<typeof membershipPlanSchema>;
/** A member is entitled only while ACTIVE (or cancelled-at-period-end but still inside the paid period) and not past the period end. */
export function entitlementActive(sub: { status: MembershipSubscriptionStatus; currentPeriodEnd: Date | null; cancelAtPeriodEnd?: boolean }, now: Date): boolean {
  if (!sub.currentPeriodEnd || now.getTime() >= sub.currentPeriodEnd.getTime()) return false;
  return sub.status === 'active' || (sub.status === 'cancelled' && sub.cancelAtPeriodEnd === true);
}

// ---- Coalition ------------------------------------------------------------
export const COALITION_MEMBER_STATES = ['invited', 'consented', 'withdrawn'] as const;
export type CoalitionMemberState = (typeof COALITION_MEMBER_STATES)[number];
export const coalitionSharesSchema = z.array(z.strictObject({ businessId: z.uuid(), shareBps: z.number().int().min(0).max(10_000) })).min(1).max(50)
  .refine((rows) => rows.reduce((sum, r) => sum + r.shareBps, 0) === 10_000, { message: 'shares must total 10000 basis points' })
  .refine((rows) => new Set(rows.map((r) => r.businessId)).size === rows.length, { message: 'duplicate business' });
/** Splits a liability amount across agreed shares with largest-remainder rounding, so the parts always sum to the total exactly. */
export function allocateLiability(totalMinor: number, shares: readonly { businessId: string; shareBps: number }[]): { businessId: string; amountMinor: number }[] {
  const base = shares.map((s) => ({ businessId: s.businessId, exact: (totalMinor * s.shareBps) / 10_000 }));
  const floors = base.map((b) => ({ businessId: b.businessId, amountMinor: Math.floor(b.exact), rest: b.exact - Math.floor(b.exact) }));
  let left = totalMinor - floors.reduce((sum, f) => sum + f.amountMinor, 0);
  for (const f of [...floors].sort((a, b) => b.rest - a.rest || a.businessId.localeCompare(b.businessId))) {
    if (left <= 0) break;
    f.amountMinor += 1; left -= 1;
  }
  return floors.map(({ businessId, amountMinor }) => ({ businessId, amountMinor }));
}

// ---- Transition execution ------------------------------------------------
export const TRANSITION_RUN_STATUSES = ['previewed', 'approved', 'executing', 'executed', 'failed'] as const;
export type TransitionRunStatus = (typeof TRANSITION_RUN_STATUSES)[number];
