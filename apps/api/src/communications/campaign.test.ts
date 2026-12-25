import { describe, expect, it } from 'vitest';
import { afterFailure, buildBusinessFacts, CampaignInputError, dedupeRecipients, monthStartUtc, parseAudience, subscriptionState, validateCampaign } from './campaign';
import { evaluateDelivery, type RecipientFacts } from './delivery-gate';
import { SyntheticMessageProvider } from './message-provider';
import { APPROVED_PLAN_ENTITLEMENTS } from './approved-plans';
import type { PlanEntitlements } from '../entitlements/entitlement-gate';

const plans: PlanEntitlements[] = [{ planId: 'p1', features: ['marketing_email', 'marketing_sms'], limits: { messages_per_month: 100 } }];
const policy = { frequencyMax: 2, frequencyWindowHours: 24, enabledChannels: ['email', 'sms'] };
const sub = { status: 'active', planId: 'p1' };
const NOW = new Date('2026-12-02T12:00:00Z');
const recipient = (over: Partial<RecipientFacts> = {}): RecipientFacts => ({ membershipStatus: 'active', consent: { email: 'granted' }, suppressedChannels: new Set(), recentMarketingSentAt: [], categoryAllowed: true, ...over });
const decide = (b: ReturnType<typeof buildBusinessFacts>, r = recipient()) => evaluateDelivery({ channel: 'email', kind: 'marketing' }, r, b, NOW);

describe('validateCampaign', () => {
  const ok = { name: 'Winter', channel: 'email', subject: 'Hi', body: 'Hello', audience: { kind: 'all_members' } };
  it('accepts a valid campaign and trims text', () => {
    expect(validateCampaign({ ...ok, name: '  Winter ' })).toEqual({ name: 'Winter', channel: 'email', subject: 'Hi', body: 'Hello', audience: { kind: 'all_members' } });
  });
  it('refuses unsupported channels, subjects off email, control characters and bad lengths', () => {
    const bad = (o: object) => { try { validateCampaign({ ...ok, ...o }); return 'ok'; } catch (e) { return e instanceof CampaignInputError ? 'refused' : 'other'; } };
    expect(bad({ channel: 'push' })).toBe('refused');
    expect(bad({ channel: 'sms' })).toBe('refused'); // subject present
    expect(bad({ channel: 'sms', subject: undefined })).toBe('ok');
    expect(bad({ body: 'x\u0000y' })).toBe('refused');
    expect(bad({ body: '' })).toBe('refused');
    expect(bad({ body: 'x'.repeat(1001) })).toBe('refused');
    expect(bad({ name: 5 })).toBe('refused');
  });
  it('audience: only all_members or a classified segment, no extra keys', () => {
    expect(parseAudience({ kind: 'rfm_segment', segment: 'loyal' })).toEqual({ kind: 'rfm_segment', segment: 'loyal' });
    for (const bad of [null, {}, { kind: 'rfm_segment', segment: 'unclassified' }, { kind: 'rfm_segment', segment: 'nope' }, { kind: 'all_members', extra: 1 }, { kind: 'customer_ids', ids: ['a'] }]) {
      expect(() => parseAudience(bad)).toThrow(CampaignInputError);
    }
  });
});

describe('buildBusinessFacts + gate (fail closed)', () => {
  it('allows only when policy, plan, feature, limit, consent and membership all hold', () => {
    expect(decide(buildBusinessFacts('email', policy, sub, plans, 0))).toEqual({ allowed: true, reasons: [] });
  });
  it('with the CCP-OD-01 baseline plans (no approved numeric limit) nothing is deliverable', () => {
    for (const planId of ['starter', 'growth']) {
      for (const channel of ['email', 'sms', 'whatsapp'] as const) expect(decide(buildBusinessFacts(channel, policy, { status: 'active', planId }, APPROVED_PLAN_ENTITLEMENTS, 0)).allowed).toBe(false);
    }
  });
  it('with no policy there is no frequency cap, so marketing is refused', () => {
    expect(decide(buildBusinessFacts('email', null, sub, plans, 0)).reasons).toContain('invalid_configuration');
  });
  it('a channel not enabled by the business is refused', () => {
    expect(decide(buildBusinessFacts('email', { ...policy, enabledChannels: ['sms'] }, sub, plans, 0)).reasons).toContain('channel_not_in_plan');
  });
  it('a plan without the feature, an unknown plan and an inactive subscription are refused', () => {
    expect(decide(buildBusinessFacts('email', policy, sub, [{ planId: 'p1', features: ['marketing_sms'], limits: { messages_per_month: 5 } }], 0)).reasons).toContain('channel_not_in_plan');
    expect(decide(buildBusinessFacts('email', policy, { status: 'active', planId: 'zzz' }, plans, 0)).allowed).toBe(false);
    expect(decide(buildBusinessFacts('email', policy, { status: 'canceled', planId: 'p1' }, plans, 0)).reasons).toContain('subscription_inactive');
    expect(decide(buildBusinessFacts('email', policy, { status: 'trialing', planId: 'p1' }, plans, 0)).reasons).toContain('subscription_inactive');
  });
  it('a missing or exhausted monthly limit is refused', () => {
    expect(decide(buildBusinessFacts('email', policy, sub, [{ planId: 'p1', features: ['marketing_email'], limits: {} }], 0)).reasons).toContain('volume_exhausted');
    expect(decide(buildBusinessFacts('email', policy, sub, plans, 100)).reasons).toContain('volume_exhausted');
    expect(decide(buildBusinessFacts('email', policy, sub, plans, 99)).allowed).toBe(true);
  });
  it('consent: none, withdrawn, other channel only; suppression; frequency', () => {
    const b = buildBusinessFacts('email', policy, sub, plans, 0);
    expect(decide(b, recipient({ consent: {} })).reasons).toContain('no_consent');
    expect(decide(b, recipient({ consent: { email: 'withdrawn' } })).reasons).toContain('consent_withdrawn');
    expect(decide(b, recipient({ consent: { sms: 'granted' } })).reasons).toContain('no_consent');
    expect(decide(b, recipient({ suppressedChannels: new Set(['email' as const]) })).reasons).toContain('suppressed');
    const recent = [new Date(NOW.getTime() - 3_600_000), new Date(NOW.getTime() - 7_200_000)];
    expect(decide(b, recipient({ recentMarketingSentAt: recent })).reasons).toContain('frequency_cap_reached');
    expect(decide(b, recipient({ membershipStatus: 'left' })).reasons).toContain('membership_not_active');
  });
});

describe('helpers', () => {
  it('maps subscription status conservatively', () => {
    expect(['active', 'past_due', 'canceled', 'trialing', 'unpaid', null].map(subscriptionState)).toEqual(['active', 'past_due', 'cancelled', 'none', 'none', 'none']);
  });
  it('dedupes recipients, first occurrence wins', () => {
    expect(dedupeRecipients(['a', 'b', 'a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
  });
  it('retries until the attempt limit then fails', () => {
    expect([1, 2, 3, 4].map(afterFailure)).toEqual(['queued', 'queued', 'failed', 'failed']);
  });
  it('month start is the first instant of the UTC month', () => {
    expect(monthStartUtc(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('SyntheticMessageProvider', () => {
  it('records, is idempotent per key, fails on demand, and carries no contact details', async () => {
    const p = new SyntheticMessageProvider();
    const m = { channel: 'email' as const, customerId: 'c1', subject: 's', body: 'b', idempotencyKey: 'k1' };
    p.failNext = 1;
    expect((await p.send(m)).ok).toBe(false);
    expect((await p.send(m)).ok).toBe(true);
    await p.send(m);
    expect(p.sent).toHaveLength(1);
    expect(JSON.stringify(p.sent)).not.toMatch(/phone|email@|address/);
  });
});
