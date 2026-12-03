import { describe, expect, it } from 'vitest';
import {
  GATED_FEATURES,
  UNGATED_FEATURES,
  evaluateFeature,
  validatePlans,
  type PlanEntitlements,
} from './entitlement-gate';

const plans: PlanEntitlements[] = [
  { planId: 'basic', features: ['loyalty_programmes', 'card_design'], limits: { branches: 1, cashiers: 3 } },
  { planId: 'pro', features: [...GATED_FEATURES], limits: { branches: 10, cashiers: 50 } },
];
const active = { subscription: 'active', planId: 'basic' } as const;

describe('entitlement gate', () => {
  it('allows a feature in the plan', () => {
    expect(evaluateFeature('card_design', active, plans)).toEqual({ allowed: true, reasons: [] });
  });
  it('denies a feature outside the plan', () => {
    expect(evaluateFeature('marketing_sms', active, plans).reasons).toEqual(['feature_not_in_plan']);
  });
  it('fails closed on unknown feature', () => {
    expect(evaluateFeature('teleport', active, plans).reasons).toEqual(['unknown_feature']);
  });
  it('denies inactive subscriptions but allows grace', () => {
    for (const s of ['past_due', 'cancelled', 'none'] as const)
      expect(evaluateFeature('card_design', { subscription: s, planId: 'basic' }, plans).reasons).toContain('subscription_inactive');
    expect(evaluateFeature('card_design', { subscription: 'grace', planId: 'basic' }, plans).allowed).toBe(true);
  });
  it('denies unknown or missing plan', () => {
    expect(evaluateFeature('card_design', { subscription: 'active', planId: 'x' }, plans).reasons).toEqual(['unknown_plan']);
    expect(evaluateFeature('card_design', { subscription: 'active', planId: null }, plans).reasons).toEqual(['unknown_plan']);
  });
  it('never gates B2B participation or other ungated features, even with no subscription', () => {
    for (const f of UNGATED_FEATURES)
      expect(evaluateFeature(f, { subscription: 'none', planId: null }, [])).toEqual({ allowed: true, reasons: [] });
  });
  it('enforces limits at the boundary', () => {
    const lim = (usage: number) => evaluateFeature('loyalty_programmes', active, plans, { key: 'branches', usage });
    expect(lim(0).allowed).toBe(true);
    expect(lim(1).reasons).toEqual(['limit_reached']);
    expect(evaluateFeature('loyalty_programmes', active, plans, { key: 'messages_per_month', usage: 0 }).reasons).toEqual(['limit_reached']);
    expect(lim(-1).reasons).toEqual(['invalid_configuration']);
    expect(lim(1.5).reasons).toEqual(['invalid_configuration']);
  });
  it('orders reasons deterministically', () => {
    expect(evaluateFeature('marketing_sms', { subscription: 'cancelled', planId: 'basic' }, plans).reasons).toEqual([
      'subscription_inactive',
      'feature_not_in_plan',
    ]);
  });
  it('rejects invalid plan configuration', () => {
    const bad = [{ planId: 'p', features: ['nope'], limits: { branches: -1, zzz: 2 } }] as unknown as PlanEntitlements[];
    expect(validatePlans(bad).length).toBe(3);
    expect(evaluateFeature('card_design', active, bad).reasons).toEqual(['invalid_configuration']);
    expect(validatePlans([plans[0]!, plans[0]!])).toEqual(['duplicate plan basic']);
  });
  it('carries no pricing fields', () => {
    expect(JSON.stringify(plans)).not.toMatch(/price|amount|kwd|currency/i);
  });
});
