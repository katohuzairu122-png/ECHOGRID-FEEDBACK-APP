import { describe, expect, it } from 'vitest';
import { estimateRecipients, evaluateDelivery, type BusinessFacts, type RecipientFacts } from './delivery-gate';

const now = new Date('2026-12-02T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const recipient = (over: Partial<RecipientFacts> = {}): RecipientFacts => ({
  membershipStatus: 'active', consent: { email: 'granted', sms: 'granted' }, suppressedChannels: new Set(), recentMarketingSentAt: [], categoryAllowed: true, ...over,
});
const business = (over: Partial<BusinessFacts> = {}): BusinessFacts => ({
  subscriptionActive: true, channelsInPlan: new Set(['email', 'sms', 'in_app']), remainingVolume: {}, frequencyCap: { max: 2, windowHours: 24 }, ...over,
});
const marketing = { channel: 'email', kind: 'marketing' } as const;

describe('consent at delivery time', () => {
  it('sends marketing with granted consent', () => expect(evaluateDelivery(marketing, recipient(), business(), now)).toEqual({ allowed: true, reasons: [] }));
  it('blocks marketing never consented, and consent withdrawn after scheduling', () => {
    expect(evaluateDelivery(marketing, recipient({ consent: {} }), business(), now).reasons).toEqual(['no_consent']);
    expect(evaluateDelivery(marketing, recipient({ consent: { email: 'withdrawn' } }), business(), now).reasons).toEqual(['consent_withdrawn']);
  });
  it('consent for one channel does not cover another', () => {
    expect(evaluateDelivery({ channel: 'whatsapp', kind: 'marketing' }, recipient(), business({ channelsInPlan: new Set(['whatsapp']) }), now).reasons).toEqual(['no_consent']);
  });
  it('a transactional message does not need marketing consent but still needs an active membership and honours suppression', () => {
    const tx = { channel: 'email', kind: 'transactional' } as const;
    expect(evaluateDelivery(tx, recipient({ consent: {} }), business(), now).allowed).toBe(true);
    expect(evaluateDelivery(tx, recipient({ suppressedChannels: new Set(['email']) }), business(), now).reasons).toEqual(['suppressed']);
  });
});

describe('customer relationship boundary', () => {
  it.each(['pending', 'suspended', 'left', 'business_exited', 'closed'] as const)('blocks a %s membership, even for service messages', (status) => {
    expect(evaluateDelivery({ channel: 'email', kind: 'transactional' }, recipient({ membershipStatus: status }), business(), now).reasons).toEqual(['membership_not_active']);
  });
});

describe('suppression', () => {
  it('blocks a suppressed channel only', () => {
    const r = recipient({ suppressedChannels: new Set(['email']) });
    expect(evaluateDelivery(marketing, r, business(), now).reasons).toEqual(['suppressed']);
    expect(evaluateDelivery({ channel: 'sms', kind: 'marketing' }, r, business(), now).allowed).toBe(true);
  });
});

describe('frequency cap', () => {
  it('counts marketing sent across all channels inside the window only', () => {
    const r = recipient({ recentMarketingSentAt: [hoursAgo(1), hoursAgo(5)] });
    expect(evaluateDelivery(marketing, r, business(), now).reasons).toEqual(['frequency_cap_reached']);
    expect(evaluateDelivery(marketing, recipient({ recentMarketingSentAt: [hoursAgo(1), hoursAgo(30)] }), business(), now).allowed).toBe(true);
  });
  it('is not applied to transactional messages', () => {
    expect(evaluateDelivery({ channel: 'email', kind: 'transactional' }, recipient({ recentMarketingSentAt: [hoursAgo(1), hoursAgo(2), hoursAgo(3)] }), business(), now).allowed).toBe(true);
  });
  it('marketing without an explicit, valid cap is never sent', () => {
    expect(evaluateDelivery(marketing, recipient(), business({ frequencyCap: undefined }), now).reasons).toEqual(['invalid_configuration']);
    expect(evaluateDelivery(marketing, recipient(), business({ frequencyCap: { max: 0, windowHours: 24 } }), now).reasons).toEqual(['invalid_configuration']);
  });
});

describe('subscription entitlements', () => {
  it('blocks when the subscription is not active', () => expect(evaluateDelivery(marketing, recipient(), business({ subscriptionActive: false }), now).reasons).toEqual(['subscription_inactive']));
  it('blocks a channel outside the plan', () => expect(evaluateDelivery(marketing, recipient(), business({ channelsInPlan: new Set(['sms']) }), now).reasons).toEqual(['channel_not_in_plan']));
  it('blocks when the volume for the period is used up, but not when the plan sets no limit', () => {
    expect(evaluateDelivery(marketing, recipient(), business({ remainingVolume: { email: 0 } }), now).reasons).toEqual(['volume_exhausted']);
    expect(evaluateDelivery(marketing, recipient(), business({ remainingVolume: { email: 1 } }), now).allowed).toBe(true);
  });
});

describe('every failed check is reported in a fixed order', () => {
  it('lists all reasons', () => {
    const d = evaluateDelivery(marketing, recipient({ membershipStatus: 'left', consent: { email: 'withdrawn' }, suppressedChannels: new Set(['email']) }), business({ subscriptionActive: false }), now);
    expect(d.reasons).toEqual(['membership_not_active', 'consent_withdrawn', 'suppressed', 'subscription_inactive']);
  });
  it('rejects an unknown channel', () => expect(evaluateDelivery({ channel: 'fax' as never, kind: 'marketing' }, recipient(), business(), now).reasons).toEqual(['invalid_configuration']));
});

describe('recipient estimate', () => {
  it('uses the same gate and the shared volume, and cannot promise more than delivery honours', () => {
    const people = [recipient(), recipient(), recipient({ consent: {} }), recipient({ membershipStatus: 'left' }), recipient()];
    expect(estimateRecipients(marketing, people, business({ remainingVolume: { email: 2 } }), now)).toEqual({
      eligible: 2, total: 5, blocked: { no_consent: 1, membership_not_active: 1, volume_exhausted: 1 },
    });
  });
});

describe('GCLAP-01E global category layer', () => {
  const transactional = { channel: 'email', kind: 'transactional' } as const;
  it('blocks marketing while the customer category is off, even with business consent', () => {
    const d = evaluateDelivery(marketing, recipient({ categoryAllowed: false }), business(), now);
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain('category_off');
    expect(d.reasons).not.toContain('no_consent');
  });
  it('an enabled category never replaces missing or withdrawn business consent', () => {
    expect(evaluateDelivery(marketing, recipient({ consent: {}, categoryAllowed: true }), business(), now).reasons).toContain('no_consent');
    expect(evaluateDelivery(marketing, recipient({ consent: { email: 'withdrawn' }, categoryAllowed: true }), business(), now).reasons).toContain('consent_withdrawn');
  });
  it('transactional messages are independent of the optional category', () => {
    expect(evaluateDelivery(transactional, recipient({ categoryAllowed: false }), business(), now).reasons).not.toContain('category_off');
  });
});

