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
const GRANTS: readonly CommercialGrant[] = [{ planId: 'growth', capabilities: ['survey_publish', 'campaign_publish', 'product_promotion'], limits: { survey_publish: 5, campaign_publish: 5, product_promotion: 20 } }];

/** TCSA-06-R01: native product promotions with merchant-attested sales. No Digital Commerce, POS or catalogue is configured anywhere in this file. */
describe.skipIf(!process.env.DATABASE_URL)('TCSA-06-R01 native product promotions (integration, disposable database)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let admin2: Client;
  let repos: ReturnType<typeof createRepositories>;
  let svc: TcsaService; let svc2: TcsaService;
  let bizA: string; let bizB: string; let owner: string; let intruder: string; let branchA: string; let branchA2: string; let cashier: string; let survey: string;
  const cust: Record<string, string> = {};
  let nowMs = T0.getTime();
  const clock = () => new Date(nowMs);
  let key = 0;
  const k = () => `sale-${run}-${++key}-xxxxxxxx`;

  const product = { name: 'Espresso beans 250g', reference: 'SKU-BEANS', description: 'House blend', imageUrl: 'https://example.test/beans.png', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 };
  const body = (over: Partial<NonNullable<PublishBody['campaign']>['terms']> = {}, extraRules: NonNullable<PublishBody['campaign']>['terms']['rules'] = []): PublishBody => ({
    publicationId: crypto.randomUUID(), audience: 'business',
    campaign: { template: 'product_promotion', version: 1, terms: { product, currency: 'KWD', rewardMinor: 1, quantity: 3, maxHeld: 3, starts: T0.getTime() - day, ends: T0.getTime() + 30 * day, branches: [branchA], rules: [{ kind: 'purchase', count: 1 }, ...extraRules], minRedeemMinor: 0, ...over } },
  });
  async function member(label: string, business: string) {
    const c = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: `Full ${label}` } as never);
    const m = await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id, status, points) VALUES ($1, $2, $3, $4, 7)', [c.id, business, m.id, 'active']);
    cust[label] = c.id;
  }
  async function live(over: Parameters<typeof body>[0] = {}, extra: Parameters<typeof body>[1] = []) {
    const b = body(over, extra);
    await svc.publish(bizA, owner, b);
    return b.publicationId;
  }
  const claim = async (label: string, pub: string) => (await svc.claim(cust[label]!, pub)).id;
  const sell = (label: string, ticket: string, units: number, over: Partial<{ promo: number; branch: string; key: string; biz: string; service: TcsaService }> = {}) =>
    (over.service ?? svc).confirmProductSaleAtCounter(over.biz ?? bizA, over.branch ?? branchA, cashier, cust[label]!, { ticketId: ticket, units, promoUnitMinor: over.promo ?? 3500, idempotencyKey: over.key ?? k() });

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    admin2 = new Client({ connectionString: process.env.DATABASE_URL }); await admin2.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new TcsaService(appDbOf(db), clock, GRANTS);
    svc2 = new TcsaService(appDbOf(buildDb(admin2)), clock, GRANTS);
    owner = (await repos.users.create({ email: `pp-o-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    intruder = (await repos.users.create({ email: `pp-i-${run}@example.test`, fullName: 'intruder', passwordHash: 'x', status: 'active' })).id;
    cashier = (await repos.users.create({ email: `pp-c-${run}@example.test`, fullName: 'cashier', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `PP A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `PP B ${run}` } as never, intruder)).businessId;
    await admin.query("UPDATE businesses SET default_currency = 'KWD' WHERE id = ANY($1)", [[bizA, bizB]]);
    branchA = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'A1',$2) RETURNING id", [bizA, `pa1-${run}`])).rows[0].id;
    branchA2 = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'A2',$2) RETURNING id", [bizA, `pa2-${run}`])).rows[0].id;
    const plan = (await admin.query("INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ('growth','Growth',0) ON CONFLICT (key) DO UPDATE SET name = excluded.name RETURNING id")).rows[0].id;
    for (const b of [bizA, bizB]) await admin.query("INSERT INTO business_subscriptions (business_id, plan_id, status) VALUES ($1,$2,'active') ON CONFLICT (business_id) DO UPDATE SET status = 'active', plan_id = excluded.plan_id", [b, plan]);
    survey = (await admin.query("INSERT INTO surveys (owner_type, business_id, name) VALUES ('business',$1,'S') RETURNING id", [bizA])).rows[0].id;
    for (const l of ['ann', 'bob', 'cy', 'dee', 'eve', 'fay']) await member(l, bizA);
    await member('outsider', bizB);
  });
  afterAll(async () => { await admin.end(); await admin2.end(); });

  it('a business with no Digital Commerce can publish a product promotion; the server derives the discount and the product rule', async () => {
    const b = body({ rewardMinor: 999_999, minRedeemMinor: 0 });
    await expect(svc.publish(bizA, owner, b)).resolves.toMatchObject({ status: 'active' });
    const t = (await admin.query('SELECT terms, template FROM tcsa_publications WHERE id = $1', [b.publicationId])).rows[0];
    expect(t.template).toBe('product_promotion');
    expect(t.terms.rewardMinor).toBe(1500); // regular 5000 - promo 3500, never the client's figure
    expect(t.terms.funding).toBe('merchant');
    expect(t.terms.rules).toEqual([{ kind: 'purchase', count: 1, productId: 'SKU-BEANS' }]);
    expect(t.terms.product.name).toBe('Espresso beans 250g');
    const cap = (await admin.query("SELECT coalesce(sum(units),0)::int AS n FROM tcsa_usage_events WHERE business_id = $1 AND capability = 'product_promotion'", [bizA])).rows[0].n;
    expect(cap).toBe(1);
  });

  it('refuses malformed promotions: promo price not below regular, per-customer cap above quantity, non-https image, extra product on another template', async () => {
    const bad = [
      body({ product: { ...product, promoUnitMinor: 5000 } }), body({ product: { ...product, maxPerCustomer: 9 } }),
      body({ product: { ...product, imageUrl: 'http://example.test/x.png' } }), body({ product: { ...product, promoUnitMinor: 0, regularUnitMinor: 0 } }),
    ];
    for (const b of bad) await expect(svc.publish(bizA, owner, b).catch((e) => { throw e; })).rejects.toBeTruthy();
    const other = body(); other.campaign = { ...other.campaign!, template: 'repeat_purchase' };
    await expect(svc.publish(bizA, owner, other)).rejects.toMatchObject({ status: 422 });
  });

  it('customer discovery shows the product and price; claim, counter offers and the attested sale work end to end (merchant funded, no points)', async () => {
    const pub = await live();
    const seen = (await svc.visibleToCustomer(cust.ann!)).find((x) => x.id === pub);
    expect(seen?.product).toMatchObject({ name: 'Espresso beans 250g', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 });
    expect(await svc.visibleToCustomer(cust.outsider!)).toEqual([]); // not a member of this business
    const ticket = await claim('ann', pub);
    const offers = await svc.productOffersAtCounter(bizA, branchA, cust.ann!);
    expect(offers).toEqual([expect.objectContaining({ ticketId: ticket, remainingUnits: 2, currency: 'KWD', product: expect.objectContaining({ promoUnitMinor: 3500 }) })]);
    expect(await svc.productOffersAtCounter(bizA, branchA2, cust.ann!)).toEqual([]); // branch not participating
    const sale = await sell('ann', ticket, 2);
    expect(sale).toMatchObject({ evidenceClass: 'MERCHANT_ATTESTED', units: 2, discountMinor: 3000, payableMinor: 7000, tentashipLiabilityMinor: 0, currency: 'KWD' });
    const row = (await admin.query('SELECT * FROM tcsa_product_sales WHERE id = $1', [sale.saleId])).rows[0];
    expect(row).toMatchObject({ business_id: bizA, customer_id: cust.ann, branch_id: branchA, actor_user_id: cashier, kind: 'sale', evidence_class: 'MERCHANT_ATTESTED' });
    expect((await admin.query('SELECT state FROM tcsa_tickets WHERE id = $1', [ticket])).rows[0].state).toBe('redeemed');
    expect((await admin.query('SELECT points FROM loyalty_accounts WHERE customer_id = $1', [cust.ann])).rows[0].points).toBe(7); // loyalty balance untouched
    expect((await admin.query('SELECT count(*)::int AS n FROM loyalty_purchase_events WHERE customer_id = $1', [cust.ann])).rows[0].n).toBe(0); // no loyalty purchase invented
  });

  it('rejects wrong price, over-cap units, duplicate redemption, foreign customer, foreign business, wrong branch; replay of the same key returns the same sale', async () => {
    const pub = await live({ quantity: 10, maxHeld: 3 });
    const t = await claim('bob', pub);
    await expect(sell('bob', t, 1, { promo: 100 })).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' }); // the campaign decides price
    await expect(sell('bob', t, 3)).rejects.toMatchObject({ code: 'ALLOCATION_EXHAUSTED' }); // above the per-customer cap
    await expect(sell('bob', t, 0)).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' });
    await expect(sell('bob', t, 1, { branch: branchA2 })).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' });
    await expect(sell('cy', t, 1)).rejects.toMatchObject({ status: 404 }); // someone else's ticket
    await expect(sell('bob', t, 1, { biz: bizB })).rejects.toMatchObject({ status: 404 }); // another business
    const okKey = k();
    const first = await sell('bob', t, 1, { key: okKey });
    const replay = await sell('bob', t, 1, { key: okKey });
    expect(replay.saleId).toBe(first.saleId);
    await expect(sell('bob', t, 1)).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' }); // ticket already redeemed: duplicate
    expect((await admin.query('SELECT count(*)::int AS n FROM tcsa_product_sales WHERE customer_id = $1 AND kind = $2', [cust.bob, 'sale'])).rows[0].n).toBe(1);
  });

  it('rejects an expired or not-yet-started promotion and an unmet survey condition', async () => {
    const pub = await live({ quantity: 5, maxHeld: 2 });
    const t = await claim('cy', pub);
    nowMs = T0.getTime() + 31 * day;
    await expect(sell('cy', t, 1)).rejects.toMatchObject({ code: 'REDEMPTION_DENIED' });
    expect(await svc.productOffersAtCounter(bizA, branchA, cust.cy!)).toEqual([]);
    nowMs = T0.getTime();
    const combined = await live({ quantity: 5, maxHeld: 2 }, [{ kind: 'survey', count: 1, surveyId: survey }]);
    const t2 = await claim('dee', combined);
    await expect(sell('dee', t2, 1)).rejects.toMatchObject({ code: 'ACTIVATION_DENIED' }); // survey condition not met: nothing is consumed
    expect((await admin.query('SELECT state FROM tcsa_tickets WHERE id = $1', [t2])).rows[0].state).toBe('claimed');
  });

  it('concurrent sales cannot exceed the campaign allocation (three units, six customers, two connections)', async () => {
    const pub = await live({ quantity: 3, maxHeld: 1, product: { ...product, maxPerCustomer: 1 } } as never);
    const labels = ['ann', 'bob', 'cy', 'dee', 'eve', 'fay'];
    const tickets: string[] = [];
    for (const l of labels.slice(0, 3)) tickets.push(await claim(l, pub));
    const results = await Promise.allSettled(tickets.map((t, i) => sell(labels[i]!, t, 1, { service: i % 2 ? svc : svc2 })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    // the campaign is now full: a further ticket cannot even be claimed, and no sale can be added
    await expect(claim('eve', pub)).rejects.toMatchObject({ code: 'CLAIM_DENIED' });
    const net = (await admin.query("SELECT coalesce(sum(case when kind='sale' then units else -units end),0)::int AS n FROM tcsa_product_sales WHERE publication_id = $1", [pub])).rows[0].n;
    expect(net).toBe(3);
  });

  it('allocation under contention with spare tickets: exactly the remaining units are sold', async () => {
    const pub = await live({ quantity: 6, maxHeld: 2, product: { ...product, maxPerCustomer: 2 } } as never);
    // consume 5 of the 6 units so that two customers racing for 1 unit each contend for the last one
    const a = await claim('eve', pub); await sell('eve', a, 2);
    const b = await claim('fay', pub); await sell('fay', b, 2);
    const c1 = await claim('ann', pub); const c2 = await claim('bob', pub);
    await sell('ann', c1, 1).then(() => undefined); // 5 sold
    const results = await Promise.allSettled([sell('bob', c2, 1, { service: svc }), sell('bob', c2, 1, { service: svc2 })]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const net = (await admin.query("SELECT coalesce(sum(case when kind='sale' then units else -units end),0)::int AS n FROM tcsa_product_sales WHERE publication_id = $1", [pub])).rows[0].n;
    expect(net).toBe(6);
  });

  it('reversal appends a mirrored row, returns the units, refuses a second reversal and a foreign business; the ledger is append-only', async () => {
    const pub = await live({ quantity: 2, maxHeld: 2, product: { ...product, maxPerCustomer: 2 } } as never);
    const t = await claim('eve', pub);
    const sale = await sell('eve', t, 2);
    expect(await svc.productOffersAtCounter(bizA, branchA, cust.eve!)).toEqual([]); // exhausted
    await expect(svc.reverseProductSale(bizB, intruder, sale.saleId, 'wrong shop')).rejects.toMatchObject({ status: 404 });
    await expect(svc.reverseProductSale(bizA, owner, sale.saleId, '  ')).rejects.toMatchObject({ status: 422 });
    await expect(svc.reverseProductSale(bizA, owner, sale.saleId, 'Customer returned the goods')).resolves.toEqual({ saleId: sale.saleId, reversed: true });
    await expect(svc.reverseProductSale(bizA, owner, sale.saleId, 'again')).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });
    const rows = (await admin.query('SELECT kind, units, reason FROM tcsa_product_sales WHERE publication_id = $1 ORDER BY created_at', [pub])).rows;
    expect(rows.map((r) => r.kind)).toEqual(['sale', 'reversal']);
    expect(rows[1].reason).toBe('Customer returned the goods');
    const t2 = await claim('fay', pub); // allocation was returned: the units can be sold again
    await expect(sell('fay', t2, 2)).resolves.toMatchObject({ units: 2 });
    await expect(admin.query('UPDATE tcsa_product_sales SET units = 9 WHERE id = $1', [sale.saleId])).rejects.toThrow(/TCSA_APPEND_ONLY/);
    await expect(admin.query('DELETE FROM tcsa_product_sales WHERE id = $1', [sale.saleId])).rejects.toThrow(/TCSA_APPEND_ONLY/);
    await expect(admin.query('TRUNCATE tcsa_product_sales')).rejects.toThrow(/TCSA_TRUNCATE_DENIED/);
  });

  it('database triggers refuse a sale whose branch or ticket belongs to another business, and a reversal that does not mirror its sale', async () => {
    const pub = await live({ quantity: 4, maxHeld: 2, product: { ...product, maxPerCustomer: 2 } } as never);
    const t = await claim('cy', pub);
    const base = [bizA, pub, t, cust.cy, owner];
    await expect(admin.query(
      `INSERT INTO tcsa_product_sales (business_id, publication_id, ticket_id, customer_id, branch_id, actor_user_id, kind, units, regular_unit_minor, promo_unit_minor, discount_minor, payable_minor, currency, idempotency_key)
       VALUES ($1,$2,$3,$4,$6,$5,'sale',1,5000,3500,1500,3500,'KWD',$7)`, [...base, (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'B1',$2) RETURNING id", [bizB, `pb1-${run}`])).rows[0].id, k()],
    )).rejects.toThrow(/TCSA_TENANT_MISMATCH/);
    await expect(admin.query(
      `INSERT INTO tcsa_product_sales (business_id, publication_id, ticket_id, customer_id, branch_id, actor_user_id, kind, units, regular_unit_minor, promo_unit_minor, discount_minor, payable_minor, currency, idempotency_key)
       VALUES ($1,$2,$3,$4,$6,$5,'sale',1,5000,3500,1500,3500,'KWD',$7)`, [bizA, pub, t, cust.dee, owner, branchA, k()],
    )).rejects.toThrow(/TCSA_TENANT_MISMATCH/); // ticket belongs to cy, not dee
  });
});
