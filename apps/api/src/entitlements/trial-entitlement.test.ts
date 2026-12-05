import { describe, expect, it } from 'vitest';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { decideEntitlement, effectiveSubscriptionStatus } from './entitlement-enforcement';

const now = new Date('2026-12-05T12:00:00Z');
const future = new Date('2026-12-10T00:00:00Z');
const past = new Date('2026-12-01T00:00:00Z');
const trial = (planKey: string | null, trialEndsAt: Date | null | undefined) => ({ status: 'trialing', planKey, trialEndsAt });
const allowed = (feature: Parameters<typeof decideEntitlement>[0], sub: Parameters<typeof decideEntitlement>[1]) => decideEntitlement(feature, sub, APPROVED_PLAN_ENTITLEMENTS, now).allowed;

describe('C4 trial entitlement correction (Owner ruling 2026-12-05)', () => {
  it('a valid unexpired Starter trial receives Starter capabilities and nothing above them', () => {
    expect(allowed('loyalty_programmes', trial('starter', future))).toBe(true);
    expect(allowed('card_design', trial('starter', future))).toBe(true);
    expect(allowed('automation_workflows', trial('starter', future))).toBe(false);
    expect(allowed('analytics_advanced', trial('starter', future))).toBe(false);
  });
  it('a valid unexpired Growth trial receives Growth capabilities', () => {
    expect(allowed('automation_workflows', trial('growth', future))).toBe(true);
    expect(allowed('analytics_advanced', trial('growth', future))).toBe(true);
  });
  it('fails closed for expired, missing, invalid or exactly-expired trials', () => {
    for (const end of [past, null, undefined, new Date('invalid'), now]) expect(allowed('loyalty_programmes', trial('starter', end))).toBe(false);
  });
  it('fails closed for a trial on an unapproved or unknown plan (free, enterprise, unknown, none)', () => {
    for (const plan of ['free', 'enterprise', 'mystery', null]) expect(allowed('loyalty_programmes', trial(plan, future))).toBe(false);
  });
  it('does not widen other statuses and never unlocks the internal sandbox capability', () => {
    for (const status of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', null]) expect(effectiveSubscriptionStatus(status, future, now)).toBe(status);
    expect(allowed('sandbox', trial('growth', future))).toBe(false);
  });
  it('an active subscription is unchanged by a stale trial date', () => {
    expect(allowed('loyalty_programmes', { status: 'active', planKey: 'starter', trialEndsAt: past })).toBe(true);
  });
});
