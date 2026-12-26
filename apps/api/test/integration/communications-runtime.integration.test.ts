import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { CommunicationService } from '../../src/communications/communication.service';
import { SyntheticMessageProvider } from '../../src/communications/message-provider';
import type { PlanEntitlements } from '../../src/entitlements/entitlement-gate';
import { appDbOf } from '../helpers/runtime-db';

const T0 = new Date('2026-12-01T10:00:00Z');
const hrs = (n: number) => new Date(T0.getTime() + n * 3_600_000);

describe.skipIf(!process.env.DATABASE_URL)('communications runtime (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const planKey = `plan-${run}`;
  const plans: PlanEntitlements[] = [{ planId: planKey, features: ['marketing_email', 'marketing_sms'], limits: { messages_per_month: 1000 } }];
  let admin: Client;
  let other: Client;
  let svc: CommunicationService;
  let svcNoPlans: CommunicationService;
  let svcB: CommunicationService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string;
  let bizB: string;
  let ownerId: string;
  const cust: Record<string, string> = {};

  /** GCLAP-01E: optional categories are off by default, so a fixture customer who is meant to receive campaigns opts in to `business_campaigns` (the default behaviour is covered by its own test below). */
  async function member(label: string, business: string, status = 'active', optIn = true) {
    const c = await repos.customers.create({ phone: `+1559${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
    await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: status as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    cust[label] = c.id;
    if (optIn) await admin.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'business_campaigns', true)", [c.id]);
  }
  const campaign = async (over: Record<string, unknown> = {}) =>
    svc.createCampaign(bizA, ownerId, { name: 'Winter', channel: 'email', subject: 'Hi', body: 'Hello there', audience: { kind: 'all_members' }, ...over });
  const go = async (provider: SyntheticMessageProvider, now = T0, over: Record<string, unknown> = {}) => {
    const c = await campaign(over);
    await svc.schedule(bizA, c.id, now);
    return { c, summary: await svc.dispatch(bizA, c.id, now, provider) };
  };
  const rows = async (campaignId: string) => (await admin.query('SELECT customer_id, status, block_reasons, attempts FROM communication_deliveries WHERE campaign_id = $1', [campaignId])).rows as { customer_id: string; status: string; block_reasons: string[] | null; attempts: number }[];
  const statusOf = async (campaignId: string, label: string) => (await rows(campaignId)).find((r) => r.customer_id === cust[label])!;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    other = new Client({ connectionString: process.env.DATABASE_URL });
    await Promise.all([admin.connect(), other.connect()]);
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new CommunicationService(appDbOf(db), plans);
    svcNoPlans = new CommunicationService(appDbOf(db), []);
    svcB = new CommunicationService(appDbOf(buildDb(other)), plans);
    ownerId = (await repos.users.create({ email: `comm-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    bizA = (await new BusinessService(appDbOf(db)).createBusiness({ name: `COMM A ${run}` } as never, ownerId)).businessId;
    bizB = (await new BusinessService(appDbOf(db)).createBusiness({ name: `COMM B ${run}` } as never, ownerId)).businessId;
    for (const l of ['yes', 'none', 'withdrawn', 'suppressed', 'later']) await member(l, bizA);
    await member('left', bizA, 'left');
    await member('b1', bizB);
    const plan = await admin.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1, $1, 0) RETURNING id', [planKey]);
    await admin.query("UPDATE business_subscriptions SET plan_id = $2, status = 'active' WHERE business_id = $1", [bizA, plan.rows[0].id]);
  });
  afterAll(async () => { await Promise.all([admin.end(), other.end()]); });

  it('fails closed with no policy: every recipient is blocked and nothing is sent', async () => {
    await svc.grantConsent(cust.yes!, bizA, 'email');
    const p = new SyntheticMessageProvider();
    const { c, summary } = await go(p);
    expect(summary).toMatchObject({ sent: 0, completed: true });
    expect(p.sent).toHaveLength(0);
    expect((await statusOf(c.id, 'yes')).block_reasons).toContain('invalid_configuration');
  });

  it('with no APPROVED plans nothing is deliverable even with policy and consent', async () => {
    await svc.setPolicy(bizA, ownerId, { frequencyMax: 1, frequencyWindowHours: 24, enabledChannels: ['email'] });
    const p = new SyntheticMessageProvider();
    const c = await svcNoPlans.createCampaign(bizA, ownerId, { name: 'np', channel: 'email', subject: 's', body: 'b', audience: { kind: 'all_members' } });
    await svcNoPlans.schedule(bizA, c.id, T0);
    await svcNoPlans.dispatch(bizA, c.id, T0, p);
    expect(p.sent).toHaveLength(0);
    expect((await statusOf(c.id, 'yes')).block_reasons).toEqual(expect.arrayContaining(['channel_not_in_plan']));
  });

  it('sends only to the consented member; records why the others were blocked; a repeat dispatch never resends', async () => {
    await svc.grantConsent(cust.withdrawn!, bizA, 'email');
    await svc.withdrawConsent(cust.withdrawn!, bizA, 'email');
    await svc.grantConsent(cust.suppressed!, bizA, 'email');
    await svc.suppress(bizA, cust.suppressed!, 'email', 'complaint');
    const p = new SyntheticMessageProvider();
    const { c, summary } = await go(p, hrs(48));
    expect(summary).toMatchObject({ sent: 1, completed: true });
    expect(p.sent.map((m) => m.customerId)).toEqual([cust.yes]);
    expect((await statusOf(c.id, 'yes')).status).toBe('sent');
    expect((await statusOf(c.id, 'none')).block_reasons).toContain('no_consent');
    expect((await statusOf(c.id, 'withdrawn')).block_reasons).toContain('consent_withdrawn');
    expect((await statusOf(c.id, 'suppressed')).block_reasons).toContain('suppressed');
    expect(await rows(c.id)).toHaveLength(5); // 'left' is not in the audience
    await expect(svc.dispatch(bizA, c.id, hrs(48), p)).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_SENDING' });
    expect(p.sent).toHaveLength(1);
  });

  it('enforces the frequency limit across campaigns', async () => {
    const p = new SyntheticMessageProvider();
    const { c } = await go(p, hrs(49)); // 1 hour after the last send; cap is 1 per 24h
    expect((await statusOf(c.id, 'yes')).block_reasons).toContain('frequency_cap_reached');
    expect(p.sent).toHaveLength(0);
    const later = await go(p, hrs(48 + 25));
    expect((await statusOf(later.c.id, 'yes')).status).toBe('sent');
  });

  it('revalidates consent at delivery time: withdrawn between scheduling and sending is honoured', async () => {
    await svc.grantConsent(cust.later!, bizA, 'email');
    const c = await campaign();
    await svc.schedule(bizA, c.id, hrs(200));
    await svc.withdrawConsent(cust.later!, bizA, 'email');
    const p = new SyntheticMessageProvider();
    await svc.dispatch(bizA, c.id, hrs(200), p);
    expect((await statusOf(c.id, 'later')).block_reasons).toContain('consent_withdrawn');
    expect(p.sent.map((m) => m.customerId)).not.toContain(cust.later);
  });

  it('only a member can grant consent, and consent is per channel', async () => {
    await expect(svc.grantConsent(cust.b1!, bizA, 'email')).rejects.toMatchObject({ code: 'NOT_A_MEMBER' });
    await expect(svc.grantConsent(cust.left!, bizA, 'email')).rejects.toMatchObject({ code: 'NOT_A_MEMBER' });
    await svc.setPolicy(bizA, ownerId, { frequencyMax: 5, frequencyWindowHours: 1, enabledChannels: ['email', 'sms'] });
    const p = new SyntheticMessageProvider();
    const { c } = await go(p, hrs(400), { channel: 'sms', subject: null });
    expect((await statusOf(c.id, 'yes')).block_reasons).toContain('no_consent'); // email consent does not cover sms
  });

  it('retries a failing provider up to the limit, then marks the delivery failed', async () => {
    await svc.setPolicy(bizA, ownerId, { frequencyMax: 50, frequencyWindowHours: 1, enabledChannels: ['email'] });
    const p = new SyntheticMessageProvider();
    p.failNext = 99;
    const c = await campaign();
    await svc.schedule(bizA, c.id, hrs(500));
    expect(await svc.dispatch(bizA, c.id, hrs(500), p)).toMatchObject({ retrying: 1, completed: false });
    expect(await svc.dispatch(bizA, c.id, hrs(500), p)).toMatchObject({ retrying: 1, completed: false });
    expect(await svc.dispatch(bizA, c.id, hrs(500), p)).toMatchObject({ failed: 1, completed: true });
    expect((await statusOf(c.id, 'yes')).attempts).toBe(3);
  });

  it('cancelling stops sending and cancels queued deliveries', async () => {
    const p = new SyntheticMessageProvider();
    p.failNext = 99;
    const c = await campaign();
    await svc.schedule(bizA, c.id, hrs(600));
    await svc.dispatch(bizA, c.id, hrs(600), p);
    const done = await svc.cancel(bizA, c.id, hrs(600));
    expect(done.status).toBe('cancelled');
    expect((await statusOf(c.id, 'yes')).status).toBe('cancelled');
    await expect(svc.dispatch(bizA, c.id, hrs(600), p)).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_SENDING' });
    await expect(svc.cancel(bizA, c.id, hrs(600))).rejects.toMatchObject({ code: 'CAMPAIGN_FINISHED' });
  });

  it('a campaign that is not due yet is not dispatched', async () => {
    const c = await campaign();
    await svc.schedule(bizA, c.id, hrs(9000));
    await expect(svc.dispatch(bizA, c.id, hrs(700), new SyntheticMessageProvider())).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_DUE' });
  });

  it('isolates tenants: another business cannot read, schedule, cancel or dispatch', async () => {
    const c = await campaign();
    await expect(svcB.getCampaign(bizB, c.id)).rejects.toMatchObject({ status: 404 });
    await expect(svcB.schedule(bizB, c.id, T0)).rejects.toMatchObject({ status: 404 });
    await expect(svcB.cancel(bizB, c.id, T0)).rejects.toMatchObject({ status: 404 });
    await expect(svcB.dispatch(bizB, c.id, T0, new SyntheticMessageProvider())).rejects.toMatchObject({ status: 404 });
    expect((await svcB.listCampaigns(bizB)).map((x) => x.id)).not.toContain(c.id);
  });

  it('database guards: one delivery per (campaign, customer); cross-tenant delivery refused; append-only and immutable rows', async () => {
    const c = await campaign();
    await admin.query('INSERT INTO communication_deliveries (campaign_id, business_id, customer_id, channel) VALUES ($1,$2,$3,$4)', [c.id, bizA, cust.yes, 'email']);
    await expect(admin.query('INSERT INTO communication_deliveries (campaign_id, business_id, customer_id, channel) VALUES ($1,$2,$3,$4)', [c.id, bizA, cust.yes, 'email'])).rejects.toThrow(/duplicate key/);
    await expect(admin.query('INSERT INTO communication_deliveries (campaign_id, business_id, customer_id, channel) VALUES ($1,$2,$3,$4)', [c.id, bizB, cust.b1, 'email'])).rejects.toThrow(/same business as its campaign/);
    await expect(admin.query('DELETE FROM communication_deliveries WHERE campaign_id = $1', [c.id])).rejects.toThrow(/never deleted/);
    await expect(admin.query('UPDATE communication_suppressions SET reason = $1', ['manual'])).rejects.toThrow(/append-only/);
    await expect(admin.query('DELETE FROM communication_suppressions')).rejects.toThrow(/append-only/);
    await svc.schedule(bizA, c.id, T0);
    await expect(admin.query("UPDATE communication_campaigns SET body = 'changed' WHERE id = $1", [c.id])).rejects.toThrow(/cannot change once it has left draft/);
    await expect(admin.query("UPDATE communication_campaigns SET status = 'completed' WHERE id = $1", [c.id])).rejects.toThrow(/invalid communication campaign status transition/);
    await expect(admin.query('TRUNCATE communication_suppressions')).rejects.toThrow(/append-only/);
    await expect(admin.query('TRUNCATE communication_policies')).rejects.toThrow(/never deleted or truncated/);
  });

  it('validates input and refuses invalid policy', async () => {
    await expect(svc.createCampaign(bizA, ownerId, { name: 'x', channel: 'push', body: 'b', audience: { kind: 'all_members' } })).rejects.toMatchObject({ code: 'CAMPAIGN_INVALID', status: 422 });
    await expect(svc.setPolicy(bizA, ownerId, { frequencyMax: 0, frequencyWindowHours: 24, enabledChannels: [] })).rejects.toMatchObject({ code: 'POLICY_INVALID' });
    await expect(svc.setPolicy(bizA, ownerId, { frequencyMax: 1, frequencyWindowHours: 24, enabledChannels: ['push'] })).rejects.toMatchObject({ code: 'POLICY_INVALID' });
  });
  it('CCP-FINAL-03: estimate runs the delivery gate, is tenant-scoped, reads only and sends nothing', async () => {
    const before = (await admin.query('SELECT count(*)::int AS n FROM communication_deliveries WHERE business_id = $1', [bizA])).rows[0].n;
    await svc.setPolicy(bizA, ownerId, { frequencyMax: 50, frequencyWindowHours: 1, enabledChannels: ['email'] });
    const est = await svc.estimate(bizA, { channel: 'email', audience: { kind: 'all_members' } }, T0);
    expect(est.audienceSize).toBe(5); // yes, none, withdrawn, suppressed, later (the 'left' member and the other business are excluded)
    expect(est.sampled).toBe(false);
    expect(est.deliveryAuthorized).toBe(true);
    expect(est.estimate.total).toBe(5);
    expect(est.estimate.eligible).toBeGreaterThanOrEqual(1);
    expect(est.estimate.eligible + Object.values(est.estimate.blocked).reduce((a, b) => a + (b ?? 0), 0)).toBe(5);
    // With no approved plans the same audience is not deliverable and the estimate says so.
    const none = await svcNoPlans.estimate(bizA, { channel: 'email', audience: { kind: 'all_members' } }, T0);
    expect(none.deliveryAuthorized).toBe(false);
    expect(none.estimate.eligible).toBe(0);
    // Another business sees only its own members.
    const b = await svcB.estimate(bizB, { channel: 'email', audience: { kind: 'all_members' } }, T0);
    expect(b.audienceSize).toBe(1);
    // Reading an estimate never writes deliveries.
    expect((await admin.query('SELECT count(*)::int AS n FROM communication_deliveries WHERE business_id = $1', [bizA])).rows[0].n).toBe(before);
  });

  it('GCLAP-01E: a consented member whose global business_campaigns category is off is blocked (category_off); switching it on sends, and it never replaces business consent', async () => {
    await member('catoff', bizA, 'active', false);
    await svc.grantConsent(cust.catoff!, bizA, 'email');
    await svc.setPolicy(bizA, ownerId, { frequencyMax: 5, frequencyWindowHours: 1, enabledChannels: ['email'] });
    const p1 = new SyntheticMessageProvider();
    const first = await go(p1, hrs(2000));
    const blocked = await statusOf(first.c.id, 'catoff');
    expect(blocked.block_reasons).toContain('category_off');
    expect(blocked.block_reasons).not.toContain('no_consent');
    expect(p1.sent.some((m) => JSON.stringify(m).includes(cust.catoff!))).toBe(false);
    await admin.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'business_campaigns', true)", [cust.catoff]);
    const p2 = new SyntheticMessageProvider();
    const second = await go(p2, hrs(2010));
    expect((await statusOf(second.c.id, 'catoff')).status).toBe('sent');
    // an enabled category with no business consent still sends nothing to that member
    await member('catonly', bizA);
    const third = await go(new SyntheticMessageProvider(), hrs(2020));
    const only = await statusOf(third.c.id, 'catonly');
    expect(only.status).not.toBe('sent');
    expect(only.block_reasons).toContain('no_consent');
  });

  it('CCP-FINAL-03: previewDraft validates exactly as creation does and stores nothing', async () => {
    const before = (await admin.query('SELECT count(*)::int AS n FROM communication_campaigns WHERE business_id = $1', [bizA])).rows[0].n;
    expect(svc.previewDraft({ name: 'n', channel: 'sms', body: 'hello', audience: { kind: 'all_members' } })).toMatchObject({ channel: 'sms', smsSegments: 1, synthetic: true });
    expect(() => svc.previewDraft({ name: 'n', channel: 'push', body: 'b', audience: { kind: 'all_members' } })).toThrow(/channel/);
    expect((await admin.query('SELECT count(*)::int AS n FROM communication_campaigns WHERE business_id = $1', [bizA])).rows[0].n).toBe(before);
  });
});
