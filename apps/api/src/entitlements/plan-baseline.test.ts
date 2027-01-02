import { describe, expect, it } from 'vitest';
import { APPROVED_SUBSCRIPTION_CATALOG } from '../billing/subscription-catalog';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { decideEntitlement } from './entitlement-enforcement';
import { GATED_FEATURES, UNGATED_FEATURES, evaluateFeature, validatePlans, type GatedFeature } from './entitlement-gate';

const planOf = (id: string) => APPROVED_PLAN_ENTITLEMENTS.find((p) => p.planId === id)!;
const active = (planKey: string | null) => ({ status: 'active', planKey });

describe('CCP-OD-01 Starter/Growth capability baseline', () => {
  it('is valid, covers only existing catalogue plans, and pins the allocation', () => {
    expect(validatePlans(APPROVED_PLAN_ENTITLEMENTS)).toEqual([]);
    const keys = new Set(APPROVED_SUBSCRIPTION_CATALOG.map((p) => p.key));
    for (const p of APPROVED_PLAN_ENTITLEMENTS) expect(keys.has(p.planId)).toBe(true);
    expect(APPROVED_PLAN_ENTITLEMENTS.map((p) => p.planId)).toEqual(['starter', 'growth', 'business']);
    expect(planOf('starter').features).toEqual(['loyalty_programmes', 'card_design', 'community_publishing']); // TSL-COMMUNITY-ACCESS-R01: every approved paid plan
    expect([...planOf('growth').features].sort()).toEqual(['analytics_advanced', 'automation_workflows', 'b2b_commercial', 'card_design', 'community_publishing', 'loyalty_programmes', 'marketing_email', 'marketing_sms', 'marketing_whatsapp', 'segments_rfm']);
    expect([...planOf('business').features].sort()).toEqual([...planOf('growth').features, 'integrations_centre', 'sandbox'].sort());
  });
  it('Free and unlisted plans never hold Community publishing', () => {
    expect(APPROVED_PLAN_ENTITLEMENTS.some((p) => p.planId === 'free' || p.planId === 'enterprise')).toBe(false);
    for (const p of APPROVED_PLAN_ENTITLEMENTS) expect(p.features).toContain('community_publishing');
  });
  it('approves NO numeric limit of any kind', () => {
    for (const p of APPROVED_PLAN_ENTITLEMENTS) expect(Object.keys(p.limits)).toEqual([]);
  });
  it('each plan is a strict superset of the one below it and only Business holds the sandbox', () => {
    for (const f of planOf('starter').features) expect(planOf('growth').features).toContain(f);
    for (const f of planOf('growth').features) expect(planOf('business').features).toContain(f);
    expect(planOf('growth').features.length).toBeGreaterThan(planOf('starter').features.length);
    expect(planOf('business').features.length).toBeGreaterThan(planOf('growth').features.length);
    for (const p of APPROVED_PLAN_ENTITLEMENTS) expect(p.features.includes('sandbox')).toBe(p.planId === 'business');
  });
  it('is immutable at runtime', () => {
    expect(Object.isFrozen(APPROVED_PLAN_ENTITLEMENTS)).toBe(true);
    for (const p of APPROVED_PLAN_ENTITLEMENTS) { expect(Object.isFrozen(p)).toBe(true); expect(Object.isFrozen(p.features)).toBe(true); expect(Object.isFrozen(p.limits)).toBe(true); }
  });
  it('Starter may use its capabilities and is refused Growth capabilities', () => {
    for (const f of planOf('starter').features) expect(decideEntitlement(f, active('starter'), APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(true);
    for (const f of ['marketing_email', 'marketing_sms', 'marketing_whatsapp', 'automation_workflows', 'segments_rfm', 'integrations_centre', 'analytics_advanced', 'b2b_commercial', 'sandbox'] as GatedFeature[]) {
      expect(decideEntitlement(f, active('starter'), APPROVED_PLAN_ENTITLEMENTS).reasons).toContain('feature_not_in_plan');
    }
    for (const f of planOf('growth').features) expect(decideEntitlement(f, active('growth'), APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(true);
  });
  it('fails closed for unapproved plans, no plan, inactive subscriptions and the internal sandbox', () => {
    for (const key of ['free', 'enterprise', 'unknown', null]) for (const f of GATED_FEATURES) expect(decideEntitlement(f, active(key), APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(false);
    for (const status of ['canceled', 'past_due', 'trialing', null]) expect(decideEntitlement('loyalty_programmes', { status, planKey: 'growth' }, APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(false);
    expect(decideEntitlement('sandbox', active('growth'), APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(false);
  });
  it('every numeric limit stays fail-closed because none is approved', () => {
    for (const key of ['messages_per_month', 'branches', 'cashiers', 'automations_active'] as const) {
      const d = evaluateFeature('marketing_email', { subscription: 'active', planId: 'growth' }, APPROVED_PLAN_ENTITLEMENTS, { key, usage: 0 });
      expect(d.allowed).toBe(false);
      expect(d.reasons).toContain('limit_reached');
    }
  });
  it('ungated capabilities stay available regardless of plan', () => {
    for (const f of UNGATED_FEATURES) expect(evaluateFeature(f, { subscription: 'none', planId: null }, APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(true);
  });
  it('pins the Owner-approved catalogue prices in exact integer cents (2026-12-05 master directive)', () => {
    const price = (k: string) => APPROVED_SUBSCRIPTION_CATALOG.find((p) => p.key === k)?.priceMonthlyCents;
    expect(['free', 'starter', 'growth', 'business'].map(price)).toEqual([0, 3000, 6000, 9990]);
    for (const k of ['free', 'starter', 'growth', 'business', 'enterprise']) expect(Number.isInteger(price(k))).toBe(true);
  });
  it('has no approved annual price: yearly stays unset until the Owner approves one', () => {
    for (const p of APPROVED_SUBSCRIPTION_CATALOG) expect(p.priceYearlyCents).toBeNull();
  });
  it('Enterprise is contractual: a zero catalogue price grants no access (it is not an approved entitlement plan)', () => {
    expect(APPROVED_PLAN_ENTITLEMENTS.some((p) => p.planId === 'enterprise')).toBe(false);
    expect(decideEntitlement('loyalty_programmes', { status: 'active', planKey: 'enterprise' }, APPROVED_PLAN_ENTITLEMENTS).allowed).toBe(false);
  });
});
