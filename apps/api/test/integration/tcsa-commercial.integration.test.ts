import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { TcsaService, type PublishBody } from '../../src/campaigns/tcsa/tcsa.service';
import type { CommercialGrant } from '../../src/entitlements/tcsa-commercial';
import { appDbOf } from '../helpers/runtime-db';

const T0 = new Date('2026-12-10T10:00:00Z');
const day = 86_400_000;
const GRANTS: readonly CommercialGrant[] = [{ planId: 'growth', capabilities: ['survey_publish', 'campaign_publish', 'combined_campaign'], limits: { survey_publish: 2, campaign_publish: 3, combined_campaign: 1 } }];

describe.skipIf(!process.env.DATABASE_URL)('TCSA-01..08 commercial campaigns (integration, disposable database)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let admin2: Client;
  let repos: ReturnType<typeof createRepositories>;
  let svc: TcsaService; let svc2: TcsaService; let denied: TcsaService;
  let bizA: string; let bizB: string; let owner: string; let intruder: string; let branchA: string; let branchA2: string;
  let survey: string; let surveyB: string; let segment: string;
  const cust: Record<string, string> = {};
  let nowMs = T0.getTime();
  const clock = () => new Date(nowMs);

  const campaign = (over: Partial<NonNullable<PublishBody['campaign']>['terms']> = {}): NonNullable<PublishBody['campaign']> => ({
    template: 'repeat_purchase', version: 1,
    terms: { currency: 'KWD', rewardMinor: 1000, quantity: 2, maxHeld: 1, starts: T0.getTime() - day, ends: T0.getTime() + 30 * day, branches: [branchA], rules: [{ kind: 'purchase', count: 2 }], minRedeemMinor: 2000, ...over },
  });
  const publishBody = (over: Partial<PublishBody> = {}): PublishBody => ({ publicationId: crypto.randomUUID(), audience: 'business', campaign: campaign(), ...over });
  async function member(label: string, business: string) {
    const c = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: `Full ${label}` } as never);
    const m = await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    const a = (await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id, status, points) VALUES ($1, $2, $3, $4, 0) RETURNING id', [c.id, business, m.id, 'active'])).rows[0].id as string;
    cust[label] = c.id; cust[`${label}:membership`] = m.id; cust[`${label}:account`] = a;
  }
  async function purchase(label: string, business: string, branch: string | null, amount: string, at: Date, status = 'confirmed') {
    return (await admin.query(
      `INSERT INTO loyalty_purchase_events (business_id, branch_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [business, branch, cust[label], cust[`${label}:membership`], cust[`${label}:account`], `p-${run}-${Math.random()}`, amount, status, at])).rows[0].id as string;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    admin2 = new Client({ connectionString: process.env.DATABASE_URL }); await admin2.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new TcsaService(appDbOf(db), clock, GRANTS);
    svc2 = new TcsaService(appDbOf(buildDb(admin2)), clock, GRANTS);
    denied = new TcsaService(appDbOf(db), clock, []); // TCSA-09: the real list now carries Owner-approved grants, so "no grant" is injected explicitly
    owner = (await repos.users.create({ email: `tcsa-o-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    intruder = (await repos.users.create({ email: `tcsa-i-${run}@example.test`, fullName: 'intruder', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `TCSA A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `TCSA B ${run}` } as never, intruder)).businessId;
    await admin.query("UPDATE businesses SET default_currency = 'KWD' WHERE id = $1", [bizA]);
    branchA = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'A1',$2) RETURNING id", [bizA, `a1-${run}`])).rows[0].id;
    branchA2 = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'A2',$2) RETURNING id", [bizA, `a2-${run}`])).rows[0].id;
    const plan = (await admin.query("INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1,'Growth',0) ON CONFLICT (key) DO UPDATE SET name = excluded.name RETURNING id", ['growth'])).rows[0].id;
    for (const b of [bizA, bizB]) await admin.query("INSERT INTO business_subscriptions (business_id, plan_id, status) VALUES ($1,$2,'active') ON CONFLICT (business_id) DO UPDATE SET status = 'active', plan_id = excluded.plan_id", [b, plan]);
    survey = (await admin.query("INSERT INTO surveys (owner_type, business_id, name) VALUES ('business',$1,'S') RETURNING id", [bizA])).rows[0].id;
    surveyB = (await admin.query("INSERT INTO surveys (owner_type, business_id, name) VALUES ('business',$1,'SB') RETURNING id", [bizB])).rows[0].id;
    segment = (await admin.query("INSERT INTO business_segments (business_id, name, rules, created_by) VALUES ($1,'seg','{}',$2) RETURNING id", [bizA, owner])).rows[0].id;
    for (const l of ['ann', 'bob', 'cy', 'dee']) await member(l, bizA);
    await member('outsider', bizB);
  });
  afterAll(async () => { await admin.end(); await admin2.end(); });

  it('fails closed with no approved grant: nothing is published or metered', async () => {
    await expect(denied.publish(bizA, owner, publishBody())).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED', status: 403 });
    const n = (await admin.query('SELECT count(*)::int AS n FROM tcsa_usage_events WHERE business_id = $1', [bizA])).rows[0].n;
    expect(n).toBe(0);
  });

  it('publishes atomically: one usage unit, the immutable publication, a replay returns the same result without a second unit', async () => {
    const body = publishBody();
    const first = await svc.publish(bizA, owner, body);
    expect(first).toEqual({ id: body.publicationId, status: 'active' });
    const replay = await svc.publish(bizA, owner, body);
    expect(replay).toEqual(first);
    const units = (await admin.query("SELECT coalesce(sum(units),0)::int AS n FROM tcsa_usage_events WHERE business_id = $1 AND capability = 'campaign_publish'", [bizA])).rows[0].n;
    expect(units).toBe(1);
    // Same id, different content: conflict, never an overwrite.
    await expect(svc.publish(bizA, owner, { ...body, campaign: campaign({ rewardMinor: 5000 }) })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    const stored = (await admin.query('SELECT terms FROM tcsa_publications WHERE id = $1', [body.publicationId])).rows[0].terms;
    expect(stored.rewardMinor).toBe(1000);
    expect(stored.merchantId).toBe(bizA);
    expect(stored.funding).toBe('merchant');
  });

  it('metering is race-safe: two connections cannot exceed the approved limit', async () => {
    // survey_publish limit is 2.
    const bodies = [0, 1, 2, 3].map(() => ({ publicationId: crypto.randomUUID(), audience: 'business' as const, surveyId: survey }));
    const results = await Promise.allSettled(bodies.map((b, i) => (i % 2 ? svc : svc2).publish(bizA, owner, b)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
    const units = (await admin.query("SELECT coalesce(sum(units),0)::int AS n FROM tcsa_usage_events WHERE business_id = $1 AND capability = 'survey_publish'", [bizA])).rows[0].n;
    expect(units).toBe(2);
  });

  it('tenant isolation and authorization: foreign survey or segment, non-member actor, and a client-supplied merchant are all refused', async () => {
    await expect(svc.publish(bizA, owner, { publicationId: crypto.randomUUID(), audience: 'business', surveyId: surveyB })).rejects.toMatchObject({ status: 404 });
    await expect(svc.publish(bizB, intruder, publishBody({ audience: 'segment', segmentId: segment }))).rejects.toMatchObject({ status: 404 });
    await expect(svc.publish(bizA, intruder, publishBody())).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    // a rule that names another merchant's survey
    await expect(svc.publish(bizA, owner, publishBody({ campaign: { template: 'purchase_feedback', version: 1, terms: { ...campaign().terms, rules: [{ kind: 'purchase', count: 1 }, { kind: 'survey', count: 1, surveyId: surveyB }] } } }))).rejects.toMatchObject({ status: 404 });
    const stray = (await admin.query('SELECT count(*)::int AS n FROM tcsa_publications WHERE business_id = $1 AND survey_id = $2', [bizA, surveyB])).rows[0].n;
    expect(stray).toBe(0);
  });

  it('network, community and public audiences stay pending review (MEDIA-01 owns their release); only member and own-segment audiences go live', async () => {
    const segB = (await admin.query("INSERT INTO business_segments (business_id, name, rules, created_by) VALUES ($1,'segb','{}',$2) RETURNING id", [bizB, intruder])).rows[0].id as string;
    const statusOf = async (audience: PublishBody['audience'], extra: Partial<PublishBody> = {}) => (await svc.publish(bizB, intruder, { publicationId: crypto.randomUUID(), audience, surveyId: surveyB, ...extra })).status;
    expect(await statusOf('segment', { segmentId: segB })).toBe('active');
    // bizB has survey_publish capacity 2 (used 1 above): the network publication takes the second unit, the next ones are refused by quota, not by audience.
    expect(await statusOf('network')).toBe('pending_review');
    await expect(statusOf('public')).rejects.toMatchObject({ status: 422, code: 'PUBLIC_AUDIENCE_DISABLED' }); // TCSA-09: public is refused before quota
    await expect(svc.publish(bizB, intruder, { publicationId: crypto.randomUUID(), audience: 'segment', surveyId: surveyB })).rejects.toMatchObject({ status: 422 }); // segment audience without a segment
  });

  it('publication rows are immutable and append-only tables refuse update and delete (database triggers)', async () => {
    const id = (await admin.query('SELECT id FROM tcsa_publications WHERE business_id = $1 AND terms IS NOT NULL LIMIT 1', [bizA])).rows[0].id;
    await expect(admin.query("UPDATE tcsa_publications SET terms = '{}'::jsonb WHERE id = $1", [id])).rejects.toThrow(/TCSA_PUBLICATION_IMMUTABLE/);
    await expect(admin.query('DELETE FROM tcsa_publications WHERE id = $1', [id])).rejects.toThrow(/TCSA_PUBLICATION_IMMUTABLE/);
    await expect(admin.query('UPDATE tcsa_usage_events SET units = 99 WHERE business_id = $1', [bizA])).rejects.toThrow(/TCSA_APPEND_ONLY/);
    await expect(admin.query('DELETE FROM tcsa_usage_events WHERE business_id = $1', [bizA])).rejects.toThrow(/TCSA_APPEND_ONLY/);
  });

  describe('tickets: claim, activate, redeem', () => {
    let pub: string;
    beforeAll(async () => {
      pub = crypto.randomUUID();
      await svc.publish(bizA, owner, { publicationId: pub, audience: 'business', campaign: campaign({ quantity: 2 }) });
    });

    it('lists the campaign only to an active member of that business', async () => {
      expect((await svc.visibleToCustomer(cust.ann!)).some((p) => p.id === pub)).toBe(true);
      expect((await svc.visibleToCustomer(cust.outsider!)).some((p) => p.id === pub)).toBe(false);
    });

    it('claims once per holder limit and respects total quantity under a two-connection race', async () => {
      const [a, b, c1] = await Promise.allSettled([svc.claim(cust.ann!, pub), svc2.claim(cust.ann!, pub), svc.claim(cust.bob!, pub)]);
      const okCount = [a, b, c1].filter((r) => r.status === 'fulfilled').length;
      expect(okCount).toBe(2); // ann once (maxHeld 1), bob once
      const issued = (await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE publication_id = $1', [pub])).rows[0].n;
      expect(issued).toBe(2);
      await expect(svc.claim(cust.cy!, pub)).rejects.toMatchObject({ code: 'CLAIM_DENIED' }); // quantity 2 reached
      await expect(svc.claim(cust.outsider!, pub)).rejects.toMatchObject({ status: 404 }); // not a member
    });

    it('activation needs measured purchase evidence after the claim, consumes it once, and redemption is single-use per ticket and per purchase', async () => {
      const annTicket = (await admin.query('SELECT id FROM tcsa_tickets WHERE publication_id = $1 AND customer_id = $2', [pub, cust.ann])).rows[0].id as string;
      await expect(svc.activate(cust.ann!, annTicket)).rejects.toMatchObject({ code: 'ACTIVATION_DENIED' });
      await expect(svc.activate(cust.bob!, annTicket)).rejects.toMatchObject({ status: 404 }); // someone else's ticket
      // purchases before the claim never count
      await purchase('ann', bizA, branchA, '5.000', new Date('2000-01-01T00:00:00Z'));
      await purchase('ann', bizA, branchA, '5.000', new Date(T0.getTime() + 1000), 'refunded');
      await expect(svc.activate(cust.ann!, annTicket)).rejects.toMatchObject({ code: 'ACTIVATION_DENIED' });
      const p1 = await purchase('ann', bizA, branchA, '5.000', new Date(T0.getTime() + 1000));
      await purchase('ann', bizA, branchA, '4.500', new Date(T0.getTime() + 2000));
      nowMs = T0.getTime() + 10_000; // evidence recorded after the claim and before 'now'
      expect(await svc.activate(cust.ann!, annTicket)).toEqual({ id: annTicket, state: 'active' });
      const consumed = (await admin.query('SELECT count(*)::int AS n FROM tcsa_evidence_consumptions WHERE ticket_id = $1', [annTicket])).rows[0].n;
      expect(consumed).toBe(2);
      // redemption: wrong branch, foreign tenant, other customer's purchase, reversed purchase are refused
      const wrongBranch = await purchase('ann', bizA, branchA2, '9.000', new Date(T0.getTime() + 3000));
      const other = await purchase('bob', bizA, branchA, '9.000', new Date(T0.getTime() + 3000));
      const reversed = await purchase('ann', bizA, branchA, '9.000', new Date(T0.getTime() + 3000), 'reversed');
      const small = await purchase('ann', bizA, branchA, '1.500', new Date(T0.getTime() + 3000));
      for (const bad of [wrongBranch, other, reversed, small]) await expect(svc.redeem(bizA, annTicket, bad)).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' });
      await expect(svc.redeem(bizB, annTicket, p1)).rejects.toMatchObject({ status: 404 });
      const good = await purchase('ann', bizA, branchA, '9.000', new Date(T0.getTime() + 3000));
      const before = (await admin.query('SELECT points FROM loyalty_accounts WHERE id = $1', [cust['ann:account']])).rows[0].points;
      const [r1, r2] = await Promise.allSettled([svc.redeem(bizA, annTicket, good), svc2.redeem(bizA, annTicket, good)]);
      expect([r1, r2].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const win = [r1, r2].find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<TcsaService['redeem']>>>;
      expect(win.value).toMatchObject({ state: 'redeemed', discountMinor: 1000, payableMinor: 8000, tentashipLiabilityMinor: 0 });
      const rows = (await admin.query('SELECT count(*)::int AS n FROM tcsa_ticket_redemptions WHERE ticket_id = $1', [annTicket])).rows[0].n;
      expect(rows).toBe(1);
      // no balance or ledger mutation by any TCSA path
      const after = (await admin.query('SELECT points FROM loyalty_accounts WHERE id = $1', [cust['ann:account']])).rows[0].points;
      expect(after).toBe(before);
      const tx = (await admin.query('SELECT count(*)::int AS n FROM loyalty_transactions WHERE loyalty_account_id = $1', [cust['ann:account']])).rows[0].n;
      expect(tx).toBe(0);
      // the same purchase can never fund a second ticket redemption
      const bobTicket = (await admin.query('SELECT id FROM tcsa_tickets WHERE publication_id = $1 AND customer_id = $2', [pub, cust.bob])).rows[0].id as string;
      await purchase('bob', bizA, branchA, '5.000', new Date(T0.getTime() + 1000));
      await purchase('bob', bizA, branchA, '5.000', new Date(T0.getTime() + 1500));
      await svc.activate(cust.bob!, bobTicket);
      await expect(svc.redeem(bizA, bobTicket, good)).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' });
    });

    it('cashier counter: lists only the identified customer\'s active tickets at this branch; redeems only against that customer\'s purchase at that branch; same locked redeem', async () => {
      const bobTicket = (await admin.query('SELECT id FROM tcsa_tickets WHERE publication_id = $1 AND customer_id = $2', [pub, cust.bob])).rows[0].id as string;
      expect((await svc.activeTicketsAtCounter(bizA, branchA, cust.bob!)).map((t) => t.id)).toEqual([bobTicket]);
      expect(await svc.activeTicketsAtCounter(bizA, branchA2, cust.bob!)).toEqual([]); // branch not in the campaign terms
      expect(await svc.activeTicketsAtCounter(bizA, branchA, cust.cy!)).toEqual([]); // another customer sees nothing
      expect(await svc.activeTicketsAtCounter(bizB, branchA, cust.bob!)).toEqual([]); // another business sees nothing
      const good = await purchase('bob', bizA, branchA, '9.000', new Date(T0.getTime() + 4000));
      const otherBranch = await purchase('bob', bizA, branchA2, '9.000', new Date(T0.getTime() + 4000));
      const annsPurchase = await purchase('ann', bizA, branchA, '9.000', new Date(T0.getTime() + 4000));
      await expect(svc.redeemAtCounter(bizA, branchA, cust.ann!, bobTicket, good)).rejects.toMatchObject({ status: 404 }); // not the identified customer's ticket
      await expect(svc.redeemAtCounter(bizA, branchA, cust.bob!, bobTicket, annsPurchase)).rejects.toMatchObject({ status: 404 }); // someone else's purchase
      await expect(svc.redeemAtCounter(bizA, branchA, cust.bob!, bobTicket, otherBranch)).rejects.toMatchObject({ status: 404 }); // purchase at another branch
      await expect(svc.redeemAtCounter(bizB, branchA, cust.bob!, bobTicket, good)).rejects.toMatchObject({ status: 404 });
      const [r1, r2] = await Promise.allSettled([svc.redeemAtCounter(bizA, branchA, cust.bob!, bobTicket, good), svc2.redeemAtCounter(bizA, branchA, cust.bob!, bobTicket, good)]);
      expect([r1, r2].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await expect(svc.redeemAtCounterByKey(bizA, branchA, cust.bob!, bobTicket, 'no-such-key')).rejects.toMatchObject({ status: 404 });
      expect(await svc.activeTicketsAtCounter(bizA, branchA, cust.bob!)).toEqual([]); // redeemed tickets leave the list
      const tx = (await admin.query('SELECT count(*)::int AS n FROM loyalty_transactions WHERE loyalty_account_id = $1', [cust['bob:account']])).rows[0].n;
      expect(tx).toBe(0);
    });

    it('cashier counter: the purchase request key the cashier app holds resolves only inside the business and for the identified customer', async () => {
      const id = await purchase('dee', bizA, branchA, '9.000', new Date(T0.getTime() + 5000));
      const key = (await admin.query('SELECT idempotency_key AS k FROM loyalty_purchase_events WHERE id = $1', [id])).rows[0].k as string;
      const dummyTicket = crypto.randomUUID();
      // ticket does not exist: refused as not found, never as a different customer's purchase
      await expect(svc.redeemAtCounterByKey(bizA, branchA, cust.dee!, dummyTicket, key)).rejects.toMatchObject({ status: 404 });
      await expect(svc.redeemAtCounterByKey(bizB, branchA, cust.dee!, dummyTicket, key)).rejects.toMatchObject({ status: 404 });
      await expect(svc.redeemAtCounterByKey(bizA, branchA, cust.ann!, dummyTicket, key)).rejects.toMatchObject({ status: 404 }); // someone else's key
    });

    it('own-segment audience: visible and claimable only by current segment members of that business; segment contents are never returned', async () => {
      const everyone = (await admin.query("INSERT INTO business_segments (business_id, name, rules, created_by) VALUES ($1,'all','[{\"field\":\"visitCount\",\"op\":\"gte\",\"value\":0}]',$2) RETURNING id", [bizA, owner])).rows[0].id as string;
      const nobody = (await admin.query("INSERT INTO business_segments (business_id, name, rules, created_by) VALUES ($1,'none','[{\"field\":\"pointsBalance\",\"op\":\"gte\",\"value\":999999999}]',$2) RETURNING id", [bizA, owner])).rows[0].id as string;
      const inPub = crypto.randomUUID(); const outPub = crypto.randomUUID();
      const roomy = new TcsaService(appDbOf(buildDb(admin)), clock, [{ planId: 'growth', capabilities: ['campaign_publish'], limits: { campaign_publish: 50 } }]); // earlier tests used this period's small allowance
      await roomy.publish(bizA, owner, { publicationId: inPub, audience: 'segment', segmentId: everyone, campaign: campaign({ quantity: 5 }) });
      await roomy.publish(bizA, owner, { publicationId: outPub, audience: 'segment', segmentId: nobody, campaign: campaign({ quantity: 5 }) });
      const seen = (await svc.visibleToCustomer(cust.dee!)).map((p) => p.id);
      expect(seen).toContain(inPub);
      expect(seen).not.toContain(outPub);
      expect(JSON.stringify(await svc.visibleToCustomer(cust.dee!))).not.toMatch(/segment/i);
      expect((await svc.visibleToCustomer(cust.outsider!)).map((p) => p.id)).not.toContain(inPub); // not a member of the business
      await expect(svc.claim(cust.dee!, outPub)).rejects.toMatchObject({ status: 404 });
      await expect(svc.claim(cust.outsider!, inPub)).rejects.toMatchObject({ status: 404 });
      expect(await svc.claim(cust.dee!, inPub)).toMatchObject({ state: 'claimed' });
    });

    it('a lapsed or downgraded business stops NEW claims and visibility; earned tickets and records remain', async () => {
      await admin.query("UPDATE business_subscriptions SET status = 'past_due' WHERE business_id = $1", [bizA]);
      try {
        expect((await svc.visibleToCustomer(cust.dee!)).some((p) => p.id === pub)).toBe(false);
        await expect(svc.claim(cust.dee!, pub)).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
        const kept = (await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE publication_id = $1', [pub])).rows[0].n;
        expect(kept).toBe(2);
        await expect(svc.publish(bizA, owner, publishBody())).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
      } finally {
        await admin.query("UPDATE business_subscriptions SET status = 'active' WHERE business_id = $1", [bizA]);
      }
    });

    it('closing a publication (the only allowed change) stops claims; reopening is refused by the database', async () => {
      const closing = crypto.randomUUID();
      await svc.publish(bizA, owner, { publicationId: closing, audience: 'business', campaign: campaign() }).catch(() => undefined);
      await admin.query("UPDATE tcsa_publications SET status = 'closed', closed_at = now() WHERE id = $1", [pub]);
      await expect(svc.claim(cust.dee!, pub)).rejects.toMatchObject({ status: 404 });
      await expect(admin.query("UPDATE tcsa_publications SET status = 'active', closed_at = NULL WHERE id = $1", [pub])).rejects.toThrow(/TCSA_PUBLICATION_IMMUTABLE|violates check/);
    });
  });

  it('the database itself refuses cross-tenant references even if application code were bypassed (triggers)', async () => {
    await expect(admin.query("INSERT INTO tcsa_publications (business_id, audience, survey_id, status, created_by) VALUES ($1,'business',$2,'active',$3)", [bizA, surveyB, owner])).rejects.toThrow(/TCSA_TENANT_MISMATCH/);
    await expect(admin.query("INSERT INTO tcsa_publications (business_id, audience, segment_id, survey_id, status, created_by) VALUES ($1,'segment',$2,$3,'active',$4)", [bizB, segment, surveyB, intruder])).rejects.toThrow(/TCSA_TENANT_MISMATCH/);
    const t = (await admin.query("SELECT id, customer_id FROM tcsa_tickets WHERE state = 'redeemed' LIMIT 1")).rows[0];
    const foreignPurchase = await purchase('outsider', bizB, null, '5.000', T0);
    const otherCustomerPurchase = await purchase('cy', bizA, branchA, '5.000', T0);
    for (const bad of [foreignPurchase, otherCustomerPurchase]) {
      await expect(admin.query('INSERT INTO tcsa_ticket_redemptions (ticket_id, business_id, purchase_id, discount_minor) VALUES ($1,$2,$3,10)', [t.id, bizA, bad])).rejects.toThrow(/TCSA_TENANT_MISMATCH/);
    }
  });

  it('ticket state transitions are validated by the database', async () => {
    const t = (await admin.query("SELECT id FROM tcsa_tickets WHERE state = 'redeemed' LIMIT 1")).rows[0]?.id as string | undefined;
    if (!t) throw new Error('fixture missing');
    await expect(admin.query("UPDATE tcsa_tickets SET state = 'claimed' WHERE id = $1", [t])).rejects.toThrow(/TCSA_TICKET_TRANSITION_NOT_ALLOWED/);
    await expect(admin.query('DELETE FROM tcsa_tickets WHERE id = $1', [t])).rejects.toThrow(/TCSA_TICKET_IMMUTABLE/);
  });
});
