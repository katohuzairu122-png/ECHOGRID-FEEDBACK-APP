import { describe, expect, it } from 'vitest';
import { decideEntitlement, isEntitlementEnforcementOn } from './entitlement-enforcement';
import type { PlanEntitlements } from './entitlement-gate';

const plan: PlanEntitlements = { planId: 'growth', features: ['segments_rfm', 'automation_workflows'], limits: {} };

describe('CONT-19 entitlement enforcement', () => {
  it('is on only for the exact string "true"', () => {
    for (const v of [undefined, 'false', 'TRUE', '1', 'yes', '']) expect(isEntitlementEnforcementOn({ ENTITLEMENT_ENFORCEMENT_ENABLED: v })).toBe(false);
    expect(isEntitlementEnforcementOn({ ENTITLEMENT_ENFORCEMENT_ENABLED: 'true' })).toBe(true);
  });
  it('with NO approved plans every gated feature is denied (fail closed, nothing guessed)', () => {
    for (const f of ['segments_rfm', 'automation_workflows', 'analytics_advanced', 'integrations_centre'] as const) {
      expect(decideEntitlement(f, { status: 'active', planKey: 'growth' }, []).allowed).toBe(false);
    }
  });
  it('an active subscription on an approved plan that includes the feature is allowed; one that lacks it is not', () => {
    expect(decideEntitlement('segments_rfm', { status: 'active', planKey: 'growth' }, [plan]).allowed).toBe(true);
    expect(decideEntitlement('analytics_advanced', { status: 'active', planKey: 'growth' }, [plan])).toMatchObject({ allowed: false, reasons: ['feature_not_in_plan'] });
  });
  it('trialing, past_due, cancelled and missing subscriptions are all denied; an unknown plan is denied', () => {
    for (const status of ['trialing', 'past_due', 'canceled', null, 'weird']) expect(decideEntitlement('segments_rfm', { status, planKey: 'growth' }, [plan]).allowed).toBe(false);
    expect(decideEntitlement('segments_rfm', { status: 'active', planKey: 'mystery' }, [plan]).reasons).toContain('unknown_plan');
    expect(decideEntitlement('segments_rfm', { status: 'active', planKey: null }, [plan]).allowed).toBe(false);
  });
});
