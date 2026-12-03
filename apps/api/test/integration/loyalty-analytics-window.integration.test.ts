import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { loadInputs, resolveWindow } from '../../src/analytics-aggregate/loyalty-analytics.data';
import { summariseLoyaltyAnalytics } from '../../src/analytics-aggregate/loyalty-analytics';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('CCP-FINAL-06 business-local analytics windows (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let db: ReturnType<typeof appDbOf>;
  let bizA: string; let bizB: string; let owner: string; let brK: string; let brNY: string; let brB: string;
  const cust: string[] = []; const mem: string[] = []; const acc: string[] = [];
  let terminalK: string; let terminalNY: string;

  async function purchase(i: number, iso: string, amount: string, status = 'confirmed', branch: string | null = brK, biz = bizA) {
    const idx = biz === bizA ? i : 5;
    await admin.query(`INSERT INTO loyalty_purchase_events (business_id, branch_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at) VALUES ($1,$2,$3,$4,$5,gen_random_uuid()::text,$6::numeric,$7,$8)`, [biz, branch, cust[idx], mem[idx], acc[idx], amount, status, iso]);
  }
  async function checkin(terminal: string, branch: string, i: number, iso: string, biz = bizA) {
    await admin.query('INSERT INTO kiosk_checkins (terminal_id, business_id, branch_id, customer_id, nonce, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [terminal, biz, branch, cust[i], `n${run}${Math.random().toString(36).slice(2, 12)}abcdef`, iso]);
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const raw = buildDb(admin); const repos = createRepositories(raw); db = appDbOf(raw);
    owner = (await repos.users.create({ email: `aw-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(db);
    bizA = (await bs.createBusiness({ name: `AW A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `AW B ${run}` } as never, owner)).businessId;
    await admin.query("UPDATE businesses SET default_timezone='Asia/Kuwait' WHERE id=$1", [bizA]);
    brK = (await admin.query("INSERT INTO branches (business_id, name, slug, timezone) VALUES ($1,'K',$2,'Asia/Kuwait') RETURNING id", [bizA, `k-${run}`])).rows[0].id;
    brNY = (await admin.query("INSERT INTO branches (business_id, name, slug, timezone) VALUES ($1,'NY',$2,'America/New_York') RETURNING id", [bizA, `ny-${run}`])).rows[0].id;
    brB = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'B',$2) RETURNING id", [bizB, `b-${run}`])).rows[0].id;
    for (let i = 0; i < 6; i += 1) {
      const biz = i === 5 ? bizB : bizA;
      const c = await repos.customers.create({ phone: `+1554${Math.floor(Math.random() * 1e9)}${i}`, fullName: `c${i}` } as never);
      await repos.customerMemberships.create({ customerId: c.id, businessId: biz, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
      const m = (await admin.query('SELECT id FROM business_customer_memberships WHERE business_id=$1 AND customer_id=$2', [biz, c.id])).rows[0].id as string;
      acc.push((await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [c.id, biz, m])).rows[0].id as string);
      cust.push(c.id); mem.push(m);
    }
    const term = async (biz: string, branch: string) => (await admin.query("INSERT INTO kiosk_terminals (business_id, branch_id, label, credential_hash) VALUES ($1,$2,'t',$3) RETURNING id", [biz, branch, 'a'.repeat(64)])).rows[0].id as string;
    terminalK = await term(bizA, brK); terminalNY = await term(bizA, brNY);
  });
  afterAll(async () => { await admin.end(); });

  it('a Kuwait business day is [21:00Z, 21:00Z): the last millisecond is in, local midnight belongs to the next day', async () => {
    await purchase(0, '2026-12-02T21:00:00.000Z', '1.000');   // first instant of local Dec 3
    await purchase(1, '2026-12-03T20:59:59.999Z', '2.000');   // last millisecond of local Dec 3
    await purchase(2, '2026-12-03T21:00:00.000Z', '4.000');   // first instant of local Dec 4
    await purchase(3, '2026-12-02T20:59:59.999Z', '8.000');   // last millisecond of local Dec 2
    const total = async (d: string) => {
      const w = await resolveWindow(db, bizA, null, { fromDate: d, toDate: d });
      expect(w.timezone).toBe('Asia/Kuwait');
      const { facts } = await loadInputs(db, bizA, null, w.from, w.to);
      return summariseLoyaltyAnalytics(facts, { minCellSize: 2 }).verified.confirmedTotalMilli;
    };
    expect(await total('2026-12-03')).toBe(3000n);
    expect(await total('2026-12-04')).toBe(4000n);
    expect(await total('2026-12-02')).toBe(8000n);
    // the same purchases in an explicit UTC day differ: the UTC day Dec 3 holds the 4.000 and 2.000 but not the 1.000
    const u = await resolveWindow(db, bizA, null, { from: '2026-12-03T00:00:00.000Z', to: '2026-12-04T00:00:00.000Z' });
    expect(u.timezone).toBe('UTC');
    expect(summariseLoyaltyAnalytics((await loadInputs(db, bizA, null, u.from, u.to)).facts, { minCellSize: 2 }).verified.confirmedTotalMilli).toBe(6000n);
  });

  it('a branch-scoped view uses the branch time zone; another business branch is not found', async () => {
    const w = await resolveWindow(db, bizA, brNY, { fromDate: '2026-12-03', toDate: '2026-12-03' });
    expect(w.timezone).toBe('America/New_York');
    expect(w.from.toISOString()).toBe('2026-12-03T05:00:00.000Z');
    await expect(resolveWindow(db, bizA, brB, { fromDate: '2026-12-03', toDate: '2026-12-03' })).rejects.toMatchObject({ status: 404 });
  });

  it('refunded and reversed purchases are reported apart, never netted, and tenant data never crosses', async () => {
    await purchase(4, '2026-12-10T10:00:00.000Z', '5.000', 'refunded');
    await purchase(4, '2026-12-10T11:00:00.000Z', '7.000', 'reversed');
    await purchase(4, '2026-12-10T12:00:00.000Z', '3.000');
    await purchase(5, '2026-12-10T12:00:00.000Z', '100.000', 'confirmed', brB, bizB);
    const w = await resolveWindow(db, bizA, null, { fromDate: '2026-12-10', toDate: '2026-12-10' });
    const v = summariseLoyaltyAnalytics((await loadInputs(db, bizA, null, w.from, w.to)).facts, { minCellSize: 2 }).verified;
    expect(v.confirmedTotalMilli).toBe(3000n);
    expect(v.excludedRefunded).toEqual({ purchases: 1, totalMilli: 5000n });
    expect(v.excludedReversed).toEqual({ purchases: 1, totalMilli: 7000n });
    const b = await resolveWindow(db, bizB, null, { fromDate: '2026-12-10', toDate: '2026-12-10' });
    expect(summariseLoyaltyAnalytics((await loadInputs(db, bizB, null, b.from, b.to)).facts, { minCellSize: 2 }).verified.confirmedTotalMilli).toBe(100000n);
  });

  it('engagement: kiosk check-ins are counted in the local window and branch, other businesses are not, and a check-in is never a sale', async () => {
    await checkin(terminalK, brK, 0, '2026-12-20T20:59:59.999Z');
    await checkin(terminalK, brK, 1, '2026-12-20T21:00:00.000Z');
    await checkin(terminalNY, brNY, 2, '2026-12-20T15:00:00.000Z');
    const w = await resolveWindow(db, bizA, null, { fromDate: '2026-12-20', toDate: '2026-12-20' }); // Kuwait: [Dec 19 21:00Z, Dec 20 21:00Z)
    expect((await loadInputs(db, bizA, null, w.from, w.to)).checkIns).toBe(2);
    const wk = await resolveWindow(db, bizA, brK, { fromDate: '2026-12-20', toDate: '2026-12-20' });
    expect((await loadInputs(db, bizA, brK, wk.from, wk.to)).checkIns).toBe(1);
    expect((await loadInputs(db, bizB, null, w.from, w.to)).checkIns).toBe(0);
    const { facts, checkIns } = await loadInputs(db, bizA, null, w.from, w.to);
    const r = summariseLoyaltyAnalytics(facts, { minCellSize: 2, engagement: { qrScans: null, checkIns } });
    expect(r.engagement).toMatchObject({ checkIns: 2, qrScans: null, unavailable: ['qrScans'], countsAsSale: false });
    expect(r.verified.confirmedPurchases).toBe(0); // check-ins added nothing to sales
  });

  it('an invalid stored time zone fails closed rather than falling back silently', async () => {
    await admin.query("UPDATE businesses SET default_timezone='Not/AZone' WHERE id=$1", [bizB]);
    await expect(resolveWindow(db, bizB, null, { fromDate: '2026-12-03', toDate: '2026-12-03' })).rejects.toMatchObject({ status: 422 });
  });
});
