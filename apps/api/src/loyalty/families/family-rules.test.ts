import { describe, expect, it } from 'vitest';
import { allocateLiability, cashbackConfigSchema, coalitionSharesSchema, computeCashbackMinor, entitlementActive, evaluateAttribution, membershipPlanSchema, nextMembershipSubscriptionStatus, referralConfigSchema, referralQualifies } from '@echo-grid-feedback/shared-types';

const att = { referrerCustomerId: 'a', inviteeCustomerId: 'b', referrerIsMember: true, inviteeHadActivityBeforeInvite: false, inviteeAlreadyAttributed: false, referrerRewardsSoFar: 0, maxRewardsPerReferrer: 3 };
describe('referral rules', () => {
  it('refuses self-referral, same identity, non-member referrer, existing members, double attribution and the limit', () => {
    expect(evaluateAttribution({ ...att, inviteeCustomerId: 'a' })).toEqual({ ok: false, reason: 'SELF_REFERRAL' });
    expect(evaluateAttribution({ ...att, sameVerifiedIdentity: true })).toEqual({ ok: false, reason: 'SAME_PERSON_ACCOUNT' });
    expect(evaluateAttribution({ ...att, referrerIsMember: false })).toEqual({ ok: false, reason: 'REFERRER_NOT_MEMBER' });
    expect(evaluateAttribution({ ...att, inviteeHadActivityBeforeInvite: true })).toEqual({ ok: false, reason: 'INVITEE_ALREADY_MEMBER' });
    expect(evaluateAttribution({ ...att, inviteeAlreadyAttributed: true })).toEqual({ ok: false, reason: 'INVITEE_ALREADY_ATTRIBUTED' });
    expect(evaluateAttribution({ ...att, referrerRewardsSoFar: 3 })).toEqual({ ok: false, reason: 'REFERRER_LIMIT_REACHED' });
    expect(evaluateAttribution(att)).toEqual({ ok: true });
  });
  it('qualifies only a purchase inside the window at or above the minimum', () => {
    const cfg = referralConfigSchema.parse({ rewardPointsReferrer: 50, minQualifyingSpendMinor: 1000, qualifyWindowDays: 10 });
    const at = new Date('2026-01-01T00:00:00Z');
    expect(referralQualifies(cfg, { purchaseMinor: 1000, attributedAt: at, now: new Date('2026-01-05T00:00:00Z') })).toBe(true);
    expect(referralQualifies(cfg, { purchaseMinor: 999, attributedAt: at, now: new Date('2026-01-05T00:00:00Z') })).toBe(false);
    expect(referralQualifies(cfg, { purchaseMinor: 1000, attributedAt: at, now: new Date('2026-01-12T00:00:00Z') })).toBe(false);
    expect(referralConfigSchema.safeParse({ rewardPointsReferrer: 0 }).success).toBe(false);
  });
});
describe('cashback rules', () => {
  it('computes whole minor units, honours the minimum and the cap, and caps the rate at 20%', () => {
    const cfg = cashbackConfigSchema.parse({ rateBps: 250, minPurchaseMinor: 1000, perPurchaseCapMinor: 500 });
    expect(computeCashbackMinor(10_000, cfg)).toBe(250);
    expect(computeCashbackMinor(999, cfg)).toBe(0);
    expect(computeCashbackMinor(1_000_000, cfg)).toBe(500);
    expect(computeCashbackMinor(1001, cashbackConfigSchema.parse({ rateBps: 1 }))).toBe(0);
    expect(cashbackConfigSchema.safeParse({ rateBps: 2001 }).success).toBe(false);
  });
});
describe('subscription lifecycle', () => {
  it('follows the allowed transitions only', () => {
    expect(nextMembershipSubscriptionStatus('pending', 'payment_confirmed')).toBe('active');
    expect(nextMembershipSubscriptionStatus('pending', 'payment_failed')).toBe('cancelled');
    expect(nextMembershipSubscriptionStatus('active', 'payment_failed')).toBe('past_due');
    expect(nextMembershipSubscriptionStatus('past_due', 'renew_confirmed')).toBe('active');
    expect(nextMembershipSubscriptionStatus('cancelled', 'renew_confirmed')).toBeNull();
    expect(nextMembershipSubscriptionStatus('expired', 'cancel')).toBeNull();
  });
  it('entitles only inside a paid period (a cancelled-at-period-end member keeps it until the end)', () => {
    const end = new Date('2026-02-01T00:00:00Z');
    expect(entitlementActive({ status: 'active', currentPeriodEnd: end }, new Date('2026-01-31T00:00:00Z'))).toBe(true);
    expect(entitlementActive({ status: 'active', currentPeriodEnd: end }, end)).toBe(false);
    expect(entitlementActive({ status: 'past_due', currentPeriodEnd: end }, new Date('2026-01-31T00:00:00Z'))).toBe(false);
    expect(entitlementActive({ status: 'cancelled', cancelAtPeriodEnd: true, currentPeriodEnd: end }, new Date('2026-01-31T00:00:00Z'))).toBe(true);
    expect(entitlementActive({ status: 'cancelled', cancelAtPeriodEnd: false, currentPeriodEnd: end }, new Date('2026-01-31T00:00:00Z'))).toBe(false);
    expect(membershipPlanSchema.safeParse({ name: 'Gold', priceMinor: 500, currency: 'usd', intervalDays: 30 }).success).toBe(false);
  });
});
describe('coalition rules', () => {
  it('allocates liability so the parts always sum exactly to the total', () => {
    const shares = [{ businessId: 'a', shareBps: 3334 }, { businessId: 'b', shareBps: 3333 }, { businessId: 'c', shareBps: 3333 }];
    for (const total of [0, 1, 7, 100, 999, 10_001]) expect(allocateLiability(total, shares).reduce((s, p) => s + p.amountMinor, 0)).toBe(total);
  });
  it('requires shares that total 100% with no duplicate business', () => {
    expect(coalitionSharesSchema.safeParse([{ businessId: crypto.randomUUID(), shareBps: 5000 }]).success).toBe(false);
    const id = crypto.randomUUID();
    expect(coalitionSharesSchema.safeParse([{ businessId: id, shareBps: 5000 }, { businessId: id, shareBps: 5000 }]).success).toBe(false);
    expect(coalitionSharesSchema.safeParse([{ businessId: crypto.randomUUID(), shareBps: 5000 }, { businessId: crypto.randomUUID(), shareBps: 5000 }]).success).toBe(true);
  });
});
