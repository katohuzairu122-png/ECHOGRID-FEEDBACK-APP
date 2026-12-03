import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { PromotionService } from '../../src/loyalty/promotions/promotion.service';
import { UNAPPROVED_POLICY } from '../../src/loyalty/promotions/promotion';
import type { OverlayPolicy } from '../../src/loyalty/overlays/overlay-guard';
import { appDbOf } from '../helpers/runtime-db';

const NOW = new Date('2026-12-03T12:00:00Z');
const APPROVED_TEST_POLICY: OverlayPolicy = { version: 7, status: 'approved' }; // test-only: no policy is approved anywhere in production
const def = (over: Record<string, unknown> = {}) => {
  const d: Record<string, unknown> = { name: 'p', kind: 'fixed_bonus', bonusPoints: 5, startsAt: '2026-01-01T00:00:00Z', endsAt: null, minPurchase: null, customerCap: null, budgetPoints: null, ...over };
  if (d.kind === 'points_multiplier') delete d.bonusPoints;
  return d;
};

describe.skipIf(!process.env.DATABASE_URL)('CCP-FINAL-02 promotions runtime (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let admin2: Client; let svc: PromotionService; let svc2: PromotionService;
  let bizA: string; let bizB: string; let owner: string;
  const cust: string[] = []; const mem: string[] = []; const acc: string[] = [];
  let bizBPurchase: string;

  async function purchase(i: number, amount = '20.000', status = 'confirmed') {
    return (await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at) VALUES ($1,$2,$3,$4,gen_random_uuid()::text,$5::numeric,$6,$7) RETURNING id`, [bizA, cust[i], mem[i], acc[i], amount, status, NOW])).rows[0].id as string;
  }
  async function activate(over: Record<string, unknown> = {}) {
    const p = await svc.create(bizA, owner, def(over));
    return svc.transition(bizA, p.id, 'active', NOW);
  }
  async function resetPromotions() { await admin.query("UPDATE promotions SET status='ended' WHERE business_id=$1 AND status<>'ended'", [bizA]); }
  const records = async (promotionId: string, status = 'active') => (await admin.query('SELECT * FROM promotion_award_records WHERE promotion_id=$1 AND status=$2', [promotionId, status])).rows;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    admin2 = new Client({ connectionString: process.env.DATABASE_URL }); await admin2.connect();
    const raw = buildDb(admin); const repos = createRepositories(raw);
    svc = new PromotionService(appDbOf(raw)); svc2 = new PromotionService(appDbOf(buildDb(admin2)));
    owner = (await repos.users.create({ email: `pr-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(raw));
    bizA = (await bs.createBusiness({ name: `PR A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `PR B ${run}` } as never, owner)).businessId;
    for (let i = 0; i < 3; i += 1) {
      const c = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}${i}`, fullName: `c${i}` } as never);
      await repos.customerMemberships.create({ customerId: c.id, businessId: bizA, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
      const m = (await admin.query('SELECT id FROM business_customer_memberships WHERE business_id=$1 AND customer_id=$2', [bizA, c.id])).rows[0].id as string;
      acc.push((await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [c.id, bizA, m])).rows[0].id as string);
      cust.push(c.id); mem.push(m);
    }
    const cB = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}`, fullName: 'cb' } as never);
    await repos.customerMemberships.create({ customerId: cB.id, businessId: bizB, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    const mB = (await admin.query('SELECT id FROM business_customer_memberships WHERE business_id=$1 AND customer_id=$2', [bizB, cB.id])).rows[0].id as string;
    const aB = (await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [cB.id, bizB, mB])).rows[0].id as string;
    bizBPurchase = (await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at) VALUES ($1,$2,$3,$4,gen_random_uuid()::text,10,'confirmed',$5) RETURNING id`, [bizB, cB.id, mB, aB, NOW])).rows[0].id as string;
  });
  afterAll(async () => { await admin.end(); await admin2.end(); });

  it('fails closed: under the unapproved policy nothing is ever recorded', async () => {
    await resetPromotions();
    const p = await activate();
    const out = await svc.evaluatePurchase(bizA, await purchase(0), 10, UNAPPROVED_POLICY, NOW);
    expect(out.recorded).toEqual([]);
    expect(out.refused).toEqual([{ promotionId: p.id, reason: 'POLICY_UNAPPROVED' }]);
    expect(await records(p.id)).toHaveLength(0);
  });

  it('records one attribution per (promotion, purchase) with exact points; a replay and a concurrent double evaluation never award twice', async () => {
    await resetPromotions();
    const m = await activate({ kind: 'points_multiplier', multiplier: '2.500' });
    const pid = await purchase(0);
    const [a, b] = await Promise.all([svc.evaluatePurchase(bizA, pid, 10, APPROVED_TEST_POLICY, NOW), svc2.evaluatePurchase(bizA, pid, 10, APPROVED_TEST_POLICY, NOW)]);
    expect(a.recorded.length + b.recorded.length).toBe(1);
    const rows = await records(m.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].points).toBe(15); // 10 base points x 2.5 = 25, so +15
    expect(rows[0].policy_version).toBe(7);
    const replay = await svc.evaluatePurchase(bizA, pid, 10, APPROVED_TEST_POLICY, NOW);
    expect(replay.recorded).toEqual([]);
    expect(replay.refused[0]?.reason).toBe('DUPLICATE_AWARD');
    expect(await records(m.id)).toHaveLength(1);
  });

  it('enforces the minimum purchase, the customer cap and expiry/start windows', async () => {
    await resetPromotions();
    const p = await activate({ minPurchase: '10.000', customerCap: 2 });
    expect((await svc.evaluatePurchase(bizA, await purchase(1, '9.999'), 0, APPROVED_TEST_POLICY, NOW)).refused[0]?.reason).toBe('BELOW_MINIMUM_OR_NO_BONUS');
    expect((await svc.evaluatePurchase(bizA, await purchase(1, '10.000'), 0, APPROVED_TEST_POLICY, NOW)).recorded).toHaveLength(1);
    expect((await svc.evaluatePurchase(bizA, await purchase(1), 0, APPROVED_TEST_POLICY, NOW)).recorded).toHaveLength(1);
    expect((await svc.evaluatePurchase(bizA, await purchase(1), 0, APPROVED_TEST_POLICY, NOW)).refused[0]?.reason).toBe('CUSTOMER_CAP_REACHED');
    expect((await svc.evaluatePurchase(bizA, await purchase(2), 0, APPROVED_TEST_POLICY, NOW)).recorded).toHaveLength(1); // the cap is per customer
    expect(await records(p.id)).toHaveLength(3);
    await resetPromotions();
    const future = await activate({ startsAt: '2027-01-01T00:00:00Z' });
    expect((await svc.evaluatePurchase(bizA, await purchase(0), 0, APPROVED_TEST_POLICY, NOW)).refused).toEqual([{ promotionId: future.id, reason: 'NOT_YET_ACTIVE' }]);
    await resetPromotions();
    const expired = await activate({ startsAt: '2026-01-01T00:00:00Z', endsAt: '2026-06-01T00:00:00Z' });
    expect((await svc.evaluatePurchase(bizA, await purchase(0), 0, APPROVED_TEST_POLICY, NOW)).refused).toEqual([{ promotionId: expired.id, reason: 'EXPIRED' }]);
    expect(await svc.endExpired(NOW)).toBeGreaterThanOrEqual(1);
    expect((await svc.get(bizA, expired.id)).status).toBe('ended');
    expect(await svc.endExpired(NOW)).toBe(0); // idempotent
  });

  it('budget is consumed atomically: concurrent evaluations never exceed it', async () => {
    await resetPromotions();
    const p = await activate({ bonusPoints: 5, budgetPoints: 10 });
    const ids = await Promise.all([0, 1, 2, 0, 1, 2].map((i) => purchase(i)));
    // one connection per concurrent worker (a single pg client cannot interleave transactions)
    const clients = await Promise.all(ids.map(async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); return c; }));
    let results;
    try { results = await Promise.all(ids.map((id, k) => new PromotionService(appDbOf(buildDb(clients[k]!))).evaluatePurchase(bizA, id, 0, APPROVED_TEST_POLICY, NOW))); }
    finally { await Promise.all(clients.map((c) => c.end())); }
    expect(results.flatMap((r) => r.recorded)).toHaveLength(2);
    const total = (await records(p.id)).reduce((a, r) => a + r.points, 0);
    expect(total).toBe(10);
    expect(results.flatMap((r) => r.refused).every((r) => r.reason === 'BUDGET_EXHAUSTED')).toBe(true);
  });

  it('a refunded or reversed purchase earns nothing, and reversing a purchase frees its cap and budget (idempotently)', async () => {
    await resetPromotions();
    const p = await activate({ bonusPoints: 5, customerCap: 1, budgetPoints: 5 });
    expect((await svc.evaluatePurchase(bizA, await purchase(0, '20', 'refunded'), 0, APPROVED_TEST_POLICY, NOW)).recorded).toEqual([]);
    const first = await purchase(0);
    expect((await svc.evaluatePurchase(bizA, first, 0, APPROVED_TEST_POLICY, NOW)).recorded).toHaveLength(1);
    expect((await svc.evaluatePurchase(bizA, await purchase(0), 0, APPROVED_TEST_POLICY, NOW)).refused[0]?.reason).toBe('CUSTOMER_CAP_REACHED');
    expect(await svc.reversePurchase(bizA, first, NOW)).toBe(1);
    expect(await svc.reversePurchase(bizA, first, NOW)).toBe(0);
    expect(await records(p.id, 'reversed')).toHaveLength(1);
    expect((await svc.evaluatePurchase(bizA, await purchase(0), 0, APPROVED_TEST_POLICY, NOW)).recorded).toHaveLength(1); // cap and budget were freed
    await expect(admin.query("UPDATE promotion_award_records SET status='active', reversed_at=NULL WHERE source_purchase_id=$1", [first])).rejects.toThrow(/final/);
  });

  it('CCP-OD-02: promotions do not stack by default; the highest comparable benefit wins; explicit stacking awards both', async () => {
    await resetPromotions();
    const a = await activate({ bonusPoints: 5 });
    const b = await activate({ kind: 'points_multiplier', multiplier: '2.000' }); // 10 base -> +10, beats +5
    const pid = await purchase(0);
    const one = await svc.evaluatePurchase(bizA, pid, 10, APPROVED_TEST_POLICY, NOW);
    expect(one.recorded.map((r) => [r.promotionId, r.points])).toEqual([[b.id, 10]]);
    expect(one.refused).toEqual([{ promotionId: a.id, reason: 'NOT_STACKABLE_LOWER_BENEFIT' }]);
    // a different purchase is deduplicated per promotion, and re-evaluating the same purchase never double-awards
    const again = await svc.evaluatePurchase(bizA, pid, 10, APPROVED_TEST_POLICY, NOW);
    expect(again.recorded).toEqual([]);
    expect(await records(b.id)).toHaveLength(1);
    expect(await records(a.id)).toHaveLength(0);
    // a purchase reversal frees the winner so the next purchase is evaluated afresh
    expect(await svc.reversePurchase(bizA, pid, NOW)).toBe(1);
    // explicit stacking, configured by a manager on the newer promotion
    const c = await activate({ bonusPoints: 3, stacksWith: [b.id] });
    const p2 = await purchase(1);
    const both = await svc.evaluatePurchase(bizA, p2, 10, APPROVED_TEST_POLICY, NOW);
    expect(both.recorded.map((r) => r.promotionId).sort()).toEqual([b.id, c.id].sort());
    expect(both.refused.map((r) => r.promotionId)).toEqual([a.id]); // a still loses to the highest benefit, and was never configured to stack
  });

  it('CCP-OD-02: an exhausted budget on the winner falls back to the next eligible benefit, never over-awards', async () => {
    await resetPromotions();
    const small = await activate({ bonusPoints: 5 });
    const big = await activate({ bonusPoints: 9, budgetPoints: 9 });
    const r1 = await svc.evaluatePurchase(bizA, await purchase(0), 0, APPROVED_TEST_POLICY, NOW);
    expect(r1.recorded.map((r) => r.promotionId)).toEqual([big.id]);
    const r2 = await svc.evaluatePurchase(bizA, await purchase(1), 0, APPROVED_TEST_POLICY, NOW);
    expect(r2.recorded.map((r) => r.promotionId)).toEqual([small.id]);
    expect(r2.refused).toContainEqual({ promotionId: big.id, reason: 'BUDGET_EXHAUSTED' });
  });

  it('lifecycle: a definition is immutable once active, an ended promotion is final, and nothing is deleted', async () => {
    const p = await svc.create(bizA, owner, def());
    await svc.transition(bizA, p.id, 'active', NOW);
    await expect(admin.query("UPDATE promotions SET definition = definition || '{\"bonusPoints\": 999}'::jsonb WHERE id=$1", [p.id])).rejects.toThrow(/immutable/);
    await svc.transition(bizA, p.id, 'ended', NOW);
    await expect(svc.transition(bizA, p.id, 'active', NOW)).rejects.toMatchObject({ status: 409 });
    await expect(admin.query('DELETE FROM promotions WHERE id=$1', [p.id])).rejects.toThrow(/never deleted/);
    await expect(svc.create(bizA, owner, def({ kind: 'points_multiplier', multiplier: '1.000' }))).rejects.toMatchObject({ status: 422 });
  });

  it('is tenant-scoped at the service and the database', async () => {
    const p = await svc.create(bizA, owner, def());
    await expect(svc.get(bizB, p.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.transition(bizB, p.id, 'active', NOW)).rejects.toMatchObject({ status: 404 });
    await expect(svc.listAwards(bizB, p.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.evaluatePurchase(bizA, bizBPurchase, 0, APPROVED_TEST_POLICY, NOW)).rejects.toMatchObject({ status: 404 });
    // the database refuses a cross-business attribution even for a privileged writer
    await expect(admin.query(`INSERT INTO promotion_award_records (business_id, promotion_id, customer_id, source_purchase_id, award_key, points, policy_version) SELECT $1, $2, customer_id, id, 'x-'||id, 1, 1 FROM loyalty_purchase_events WHERE id=$3`, [bizB, p.id, bizBPurchase])).rejects.toThrow(/same business/);
  });
});
