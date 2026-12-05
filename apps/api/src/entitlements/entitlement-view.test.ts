import { describe, expect, it } from 'vitest';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { FEATURE_CONTROL_KEYS, buildEntitlementView, inactiveControlsFromEnv, minimumPlanFor, subscriptionView } from './entitlement-view';
import { GATED_FEATURES, type GatedFeature } from './entitlement-gate';

const now = new Date('2026-12-05T12:00:00Z');
const future = new Date('2026-12-12T00:00:00Z');
const base = { now, customerCount: 0, capacityEnforced: false } as const;
const state = (v: ReturnType<typeof buildEntitlementView>, f: GatedFeature) => v.features.find((x) => x.feature === f)!;

describe('ENT-UX-01 entitlement view', () => {
  it('covers every gated feature exactly once', () => {
    expect(buildEntitlementView({ ...base, status: 'active', planKey: 'starter' }).features.map((f) => f.feature)).toEqual([...GATED_FEATURES]);
  });
  it('Free: every approved capability is locked and points at the lowest approved plan', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'free' });
    expect(state(v, 'loyalty_programmes')).toEqual({ feature: 'loyalty_programmes', state: 'locked_subscription', minimumPlan: 'starter' });
    expect(state(v, 'automation_workflows')).toEqual({ feature: 'automation_workflows', state: 'locked_subscription', minimumPlan: 'growth' });
    expect(state(v, 'sandbox')).toEqual({ feature: 'sandbox', state: 'locked_subscription', minimumPlan: 'business' });
    expect(state(v, 'b2b_commercial')).toEqual({ feature: 'b2b_commercial', state: 'locked_subscription', minimumPlan: 'growth' });
  });
  it('a feature that no approved plan includes is unavailable, never purchasable', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'growth', plans: APPROVED_PLAN_ENTITLEMENTS.map((p) => ({ ...p, features: p.features.filter((f) => f !== 'sandbox') })) });
    expect(state(v, 'sandbox')).toEqual({ feature: 'sandbox', state: 'unavailable', minimumPlan: null });
  });
  it('Starter: Starter capabilities are available, Growth capabilities are locked to Growth', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'starter' });
    expect(state(v, 'card_design').state).toBe('available');
    expect(state(v, 'analytics_advanced')).toMatchObject({ state: 'locked_subscription', minimumPlan: 'growth' });
  });
  it('Growth: everything except advanced integrations and the sandbox is available, and those point at Business', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'growth' });
    for (const f of GATED_FEATURES) if (f !== 'sandbox' && f !== 'integrations_centre') expect(state(v, f).state).toBe('available');
    expect(state(v, 'integrations_centre')).toMatchObject({ state: 'locked_subscription', minimumPlan: 'business' });
    expect(state(v, 'sandbox')).toMatchObject({ state: 'locked_subscription', minimumPlan: 'business' });
  });
  it('Business: everything approved is available', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'business' });
    for (const f of GATED_FEATURES) expect(state(v, f).state).toBe('available');
  });
  it('contractual Enterprise has no approved allocation, so nothing is shown as available and the view carries no price', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'enterprise' });
    expect(v.features.some((f) => f.state === 'available')).toBe(false);
    for (const planKey of ['free', 'starter', 'growth', 'business', 'enterprise']) expect(JSON.stringify(buildEntitlementView({ ...base, status: 'active', planKey }))).not.toMatch(/price|\$|cents/i);
  });
  it('valid trial shows its plan; expired and unknown trials are locked', () => {
    expect(state(buildEntitlementView({ ...base, status: 'trialing', planKey: 'starter', trialEndsAt: future }), 'loyalty_programmes').state).toBe('available');
    expect(buildEntitlementView({ ...base, status: 'trialing', planKey: 'starter', trialEndsAt: future }).subscription).toBe('trial');
    expect(state(buildEntitlementView({ ...base, status: 'trialing', planKey: 'starter', trialEndsAt: new Date('2026-12-01') }), 'loyalty_programmes').state).toBe('locked_subscription');
    expect(subscriptionView('trialing', null, now)).toBe('none');
  });
  it('past_due, cancelled and no subscription lock capabilities', () => {
    for (const status of ['past_due', 'canceled', null]) expect(state(buildEntitlementView({ ...base, status, planKey: 'growth' }), 'segments_rfm').state).toBe('locked_subscription');
  });
  it('an inactive control or missing provider is never presented as purchasable', () => {
    const v = buildEntitlementView({ ...base, status: 'active', planKey: 'free', inactiveControls: new Set<GatedFeature>(['marketing_email']), missingProviders: new Set<GatedFeature>(['marketing_sms']) });
    expect(state(v, 'marketing_email')).toEqual({ feature: 'marketing_email', state: 'control_inactive', minimumPlan: null });
    expect(state(v, 'marketing_sms')).toEqual({ feature: 'marketing_sms', state: 'provider_missing', minimumPlan: null });
  });
  it('minimumPlan only ever names an approved plan', () => {
    for (const f of GATED_FEATURES) expect([null, 'starter', 'growth', 'business']).toContain(minimumPlanFor(f, APPROVED_PLAN_ENTITLEMENTS));
  });
});

describe('CAP-UX-01 capacity indicator', () => {
  const cap = (count: number, planKey = 'starter', enforced = false) => buildEntitlementView({ ...base, status: 'active', planKey, customerCount: count, capacityEnforced: enforced }).capacity;
  it('Starter shows count, limit, remaining, percent and level', () => {
    expect(cap(0)).toMatchObject({ count: 0, limit: 150, remaining: 150, percentConsumed: 0, level: 'ok', upgradeTo: 'growth', enforced: false });
    expect(cap(120)).toMatchObject({ remaining: 30, percentConsumed: 80, level: 'warning' });
    expect(cap(135)).toMatchObject({ percentConsumed: 90, level: 'upgrade_recommended' });
    expect(cap(143)).toMatchObject({ percentConsumed: 95, level: 'prominent_warning' });
    expect(cap(150)).toMatchObject({ remaining: 0, percentConsumed: 100, level: 'reached' });
    expect(cap(150).thresholds).toEqual({ warning: 120, upgrade: 135, prominent: 143, reached: 150 });
  });
  it('a business above its limit reports 0 remaining and at most 100 percent', () => {
    expect(cap(180)).toMatchObject({ remaining: 0, percentConsumed: 100, level: 'reached' });
  });
  it('plans without an enforced limit report only the count (never "unlimited")', () => {
    for (const planKey of ['free', 'growth', 'business', 'enterprise']) expect(cap(500, planKey)).toMatchObject({ count: 500, limit: null, remaining: null, percentConsumed: null, level: null, upgradeTo: null });
  });
  it('reports the independent enforcement control without changing the figures', () => {
    expect(cap(10, 'starter', true).enforced).toBe(true);
    expect(cap(10, 'starter', false).enforced).toBe(false);
  });
});

describe('feature controls', () => {
  it('only the exact string "true" activates a control; everything else is inactive and never purchasable', () => {
    const on = Object.fromEntries(Object.values(FEATURE_CONTROL_KEYS).map((k) => [k, 'true']));
    expect(inactiveControlsFromEnv(on).size).toBe(0);
    expect(inactiveControlsFromEnv({ ...on, COMMUNICATIONS_ENABLED: 'TRUE' })).toEqual(new Set(['marketing_email', 'marketing_sms', 'marketing_whatsapp']));
    expect(inactiveControlsFromEnv({}).has('automation_workflows')).toBe(true);
    const v = buildEntitlementView({ now: new Date('2026-12-05T12:00:00Z'), customerCount: 0, capacityEnforced: false, status: 'active', planKey: 'free', inactiveControls: inactiveControlsFromEnv({}) });
    expect(v.features.find((f) => f.feature === 'automation_workflows')).toMatchObject({ state: 'control_inactive', minimumPlan: null });
    expect(v.features.find((f) => f.feature === 'loyalty_programmes')).toMatchObject({ state: 'locked_subscription' });
  });
});
