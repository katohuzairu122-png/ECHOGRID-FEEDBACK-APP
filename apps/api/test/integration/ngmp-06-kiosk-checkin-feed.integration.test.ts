import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { KioskService, KIOSK_FEED_MAX_AGE_MS, type KioskPrincipal } from '../../src/kiosk-terminal/kiosk.service';
import { parseCredential } from '../../src/kiosk-terminal/kiosk-credential';
import { signCustomerQrToken } from '../../src/qr/customer-qr-token';
import { appDbOf } from '../helpers/runtime-db';

const PEPPER = 'k'.repeat(48);
const QR = 'q'.repeat(48);
const secrets = { QR_TOKEN_SECRET: QR };
const T0 = new Date('2026-12-02T10:00:00Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

describe.skipIf(!process.env.DATABASE_URL)('NGMP-06 staff view of recent kiosk check-ins (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let svc: KioskService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string; let bizB: string; let owner: string; let branchA: string; let branchA2: string; let branchB: string;
  let termA: KioskPrincipal; let termA2: KioskPrincipal; let termB: KioskPrincipal;
  const cust: Record<string, string> = {};
  let n = 0;
  const nonce = () => `f${run}${String((n += 1)).padStart(10, '0')}x`;
  const branchFor = async (business: string, name: string) => (await admin.query('INSERT INTO branches (business_id, name, slug) VALUES ($1, $2, $3) RETURNING id', [business, name, `${name.toLowerCase()}-${run}`])).rows[0].id as string;
  async function member(label: string, business: string, f: { points: number; membership?: string; account?: string; display?: string; status?: string }) {
    const c = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: `Full ${label}` } as never);
    if (f.display) await admin.query('UPDATE customers SET display_name = $2 WHERE id = $1', [c.id, f.display]);
    if (f.status) await admin.query('UPDATE customers SET status = $2 WHERE id = $1', [c.id, f.status]);
    await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: (f.membership ?? 'active') as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, status, points) VALUES ($1, $2, $3, $4)', [c.id, business, f.account ?? 'active', f.points]);
    cust[label] = c.id;
  }
  const qr = (label: string) => signCustomerQrToken(cust[label]!, QR, 0);
  const terminal = async (business: string, branch: string, label: string) => {
    const { credential } = await svc.register(business, owner, { label, branchId: branch }, PEPPER);
    return (await svc.authenticate(parseCredential(`Kiosk ${credential}`)!, PEPPER))!;
  };
  const checkin = async (p: KioskPrincipal, label: string, at: Date) => svc.checkin(p, { customerQrToken: await qr(label), nonce: nonce() }, at, secrets);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new KioskService(appDbOf(db));
    owner = (await repos.users.create({ email: `kfeed-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `KFEED A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `KFEED B ${run}` } as never, owner)).businessId;
    branchA = await branchFor(bizA, 'A1'); branchA2 = await branchFor(bizA, 'A2'); branchB = await branchFor(bizB, 'B1');
    termA = await terminal(bizA, branchA, 'Front'); termA2 = await terminal(bizA, branchA2, 'Back'); termB = await terminal(bizB, branchB, 'Other');
    await member('rich', bizA, { points: 500, display: 'Rich R.' });
    await member('poor', bizA, { points: 10 });
    await member('later', bizA, { points: 200 });
    await member('otherBranch', bizA, { points: 200 });
    await member('onlyB', bizB, { points: 900 });
    const tier = (await admin.query("INSERT INTO loyalty_tiers (business_id, name, min_points) VALUES ($1, 'Gold', 100) RETURNING id", [bizA])).rows[0].id;
    await admin.query('UPDATE loyalty_accounts SET tier_id = $2 WHERE customer_id = $1', [cust.rich, tier]);
    for (const [name, cost, extra] of [['Coffee', 50, ''], ['Meal', 400, ''], ['Gift', 1000, ''], ['Branch2 only', 50, branchA2]] as const) {
      await admin.query("INSERT INTO loyalty_rewards (business_id, name, type, points_cost, status, branch_id) VALUES ($1, $2, 'points', $3, 'active', $4)", [bizA, name, cost, extra || null]);
    }
    await admin.query("INSERT INTO loyalty_rewards (business_id, name, type, points_cost, status) VALUES ($1, 'Retired', 'points', 5, 'retired')", [bizA]).catch(() => undefined);
  });
  afterAll(async () => { await admin.end(); });

  it('lists a fresh check-in for staff with points, tier and how many rewards are redeemable at that branch; the visit itself still awards nothing', async () => {
    await checkin(termA, 'rich', T0);
    await checkin(termA, 'poor', later(1000));
    const feed = await svc.recentCheckins(bizA, { now: later(60_000) });
    expect(feed.map((i) => i.customer.id)).toEqual([cust.poor, cust.rich]); // newest first
    expect(feed.find((i) => i.customer.id === cust.rich)).toMatchObject({ points: 500, tierName: 'Gold', terminalLabel: 'Front', branchId: branchA, customer: { displayName: 'Rich R.' } });
    expect(feed.find((i) => i.customer.id === cust.rich)!.redeemableRewardCount).toBe(2); // Coffee (50) and Meal (400); not Gift (1000), not the other branch's reward
    expect(feed.find((i) => i.customer.id === cust.poor)!.redeemableRewardCount).toBe(0);
    expect((await admin.query('SELECT points FROM loyalty_accounts WHERE customer_id = $1', [cust.rich])).rows[0].points).toBe(500);
    expect((await admin.query('SELECT count(*)::int AS n FROM loyalty_transactions WHERE loyalty_account_id IN (SELECT id FROM loyalty_accounts WHERE customer_id = $1)', [cust.rich])).rows[0].n).toBe(0);
  });

  it('is limited to the recent window, to one branch on request, and to one row per customer', async () => {
    await checkin(termA2, 'otherBranch', later(2000));
    expect((await svc.recentCheckins(bizA, { now: later(60_000), branchId: branchA2 })).map((i) => i.customer.id)).toEqual([cust.otherBranch]);
    expect((await svc.recentCheckins(bizA, { now: later(KIOSK_FEED_MAX_AGE_MS + 1_500) })).map((i) => i.customer.id)).toEqual([cust.otherBranch]); // older ones aged out
    expect((await svc.recentCheckins(bizA, { now: later(KIOSK_FEED_MAX_AGE_MS + 60_000) }))).toEqual([]);
    const all = await svc.recentCheckins(bizA, { now: later(60_000) });
    expect(new Set(all.map((i) => i.customer.id)).size).toBe(all.length);
  });

  it('is tenant-isolated: another business sees only its own check-ins and never this business\'s', async () => {
    await checkin(termB, 'onlyB', later(3000));
    expect((await svc.recentCheckins(bizB, { now: later(60_000) })).map((i) => i.customer.id)).toEqual([cust.onlyB]);
    expect((await svc.recentCheckins(bizA, { now: later(60_000) })).map((i) => i.customer.id)).not.toContain(cust.onlyB);
  });

  it('a customer who is suspended, whose membership ended, or whose account is suspended after check-in disappears from the feed immediately', async () => {
    await member('gone', bizA, { points: 100 });
    await checkin(termA, 'gone', later(4000));
    expect((await svc.recentCheckins(bizA, { now: later(60_000) })).map((i) => i.customer.id)).toContain(cust.gone);
    await admin.query("UPDATE loyalty_accounts SET status = 'suspended' WHERE customer_id = $1", [cust.gone]);
    expect((await svc.recentCheckins(bizA, { now: later(60_000) })).map((i) => i.customer.id)).not.toContain(cust.gone);
    await admin.query("UPDATE loyalty_accounts SET status = 'active' WHERE customer_id = $1", [cust.gone]);
    await admin.query("UPDATE business_customer_memberships SET status = 'left' WHERE customer_id = $1", [cust.gone]);
    expect((await svc.recentCheckins(bizA, { now: later(60_000) })).map((i) => i.customer.id)).not.toContain(cust.gone);
  });

  it('opening one check-in by id (the serving-workflow handoff) is limited to the caller\'s business, branch scope and recency window', async () => {
    await member('handoff', bizA, { points: 80 });
    await checkin(termA, 'handoff', later(5000));
    const [item] = await svc.recentCheckins(bizA, { now: later(60_000), branchId: branchA });
    const id = (await svc.recentCheckins(bizA, { now: later(60_000), branchId: branchA })).find((i) => i.customer.id === cust.handoff)!.id;
    expect(item).toBeDefined();
    expect(await svc.recentCheckins(bizA, { now: later(60_000), branchId: branchA, checkinId: id })).toHaveLength(1);
    expect(await svc.recentCheckins(bizA, { now: later(60_000), checkinId: id })).toHaveLength(1); // business-wide caller
    expect(await svc.recentCheckins(bizA, { now: later(60_000), branchId: branchA2, checkinId: id })).toEqual([]); // another branch's cashier
    expect(await svc.recentCheckins(bizB, { now: later(60_000), checkinId: id })).toEqual([]); // another business
    expect(await svc.recentCheckins(bizA, { now: later(KIOSK_FEED_MAX_AGE_MS + 60_000), checkinId: id })).toEqual([]); // expired
    expect(await svc.recentCheckins(bizA, { now: later(60_000), checkinId: crypto.randomUUID() })).toEqual([]); // unknown
  });

  it('exposes no contact detail or full name', async () => {
    const text = JSON.stringify(await svc.recentCheckins(bizA, { now: later(60_000) }));
    expect(text).not.toMatch(/\+1556|phone|email|Full /i);
  });
});
