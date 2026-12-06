import { describe, expect, it } from 'vitest';
import { allowsCommercialSubscription } from './b2b-commercial-entitlement';

const now = new Date('2026-12-06T12:00:00Z');
const future = new Date('2026-12-07T12:00:00Z');
const active = { status: 'active', currentPeriodEnd: future, trialEndsAt: null };

describe('paid B2B access uses the current approved plan and billing window', () => {
  it.each(['free', 'starter', 'enterprise', 'unknown', null])('does not grant commercial access to %s', (planKey) => {
    expect(allowsCommercialSubscription({ ...active, planKey }, now)).toBe(false);
  });

  it.each(['growth', 'business'])('grants approved %s only within its billing window', (planKey) => {
    expect(allowsCommercialSubscription({ ...active, planKey }, now)).toBe(true);
    expect(allowsCommercialSubscription({ ...active, planKey, currentPeriodEnd: now }, now)).toBe(false);
    expect(allowsCommercialSubscription({ ...active, planKey, status: 'canceled' }, now)).toBe(false);
  });

  it('gives a valid trial only its own plan and denies at expiry', () => {
    const trial = { status: 'trialing', currentPeriodEnd: null, trialEndsAt: future };
    expect(allowsCommercialSubscription({ ...trial, planKey: 'starter' }, now)).toBe(false);
    expect(allowsCommercialSubscription({ ...trial, planKey: 'growth' }, now)).toBe(true);
    expect(allowsCommercialSubscription({ ...trial, planKey: 'growth', trialEndsAt: now }, now)).toBe(false);
  });
});
