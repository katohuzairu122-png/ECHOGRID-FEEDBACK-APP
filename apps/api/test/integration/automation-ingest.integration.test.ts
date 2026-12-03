import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { AutomationService } from '../../src/automation/automation.service';
import { ingestPurchasesDurable } from '../../src/automation/automation-ingest';
import { appDbOf } from '../helpers/runtime-db';

const NOW = new Date('2026-12-03T12:00:00Z');
const CUSTOMERS = 6;
const PER_CUSTOMER = 90; // 540 qualifying purchases for one business: more than the old 500 per-sweep limit

describe.skipIf(!process.env.DATABASE_URL)('CCP-FINAL-01 durable automation ingest (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let admin2: Client;
  let svc: AutomationService; let db: ReturnType<typeof appDbOf>; let db2: ReturnType<typeof appDbOf>; let svc2: AutomationService;
  let biz: string; let bizOther: string; let owner: string; let wf: string;
  const customers: string[] = [];
  const memberships: string[] = []; const accounts: string[] = [];

  const checkpoint = async (b = biz) => (await admin.query('SELECT * FROM automation_ingest_checkpoints WHERE business_id=$1', [b])).rows[0];
  const runCount = async () => (await admin.query('SELECT count(*)::int AS n FROM automation_runs WHERE workflow_id=$1', [wf])).rows[0].n as number;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    admin2 = new Client({ connectionString: process.env.DATABASE_URL }); await admin2.connect();
    const raw = buildDb(admin); const raw2 = buildDb(admin2);
    const repos = createRepositories(raw);
    db = appDbOf(raw); db2 = appDbOf(raw2);
    svc = new AutomationService(db); svc2 = new AutomationService(db2);
    owner = (await repos.users.create({ email: `ai-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(db);
    biz = (await bs.createBusiness({ name: `AI A ${run}` } as never, owner)).businessId;
    bizOther = (await bs.createBusiness({ name: `AI B ${run}` } as never, owner)).businessId;
    for (let i = 0; i < CUSTOMERS; i += 1) {
      const c = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}${i}`, fullName: `c${i}` } as never);
      await repos.customerMemberships.create({ customerId: c.id, businessId: biz, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
      const m = (await admin.query('SELECT id FROM business_customer_memberships WHERE business_id=$1 AND customer_id=$2', [biz, c.id])).rows[0].id as string;
      const a = (await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [c.id, biz, m])).rows[0].id as string;
      customers.push(c.id); memberships.push(m); accounts.push(a);
    }
    wf = (await svc.enable(biz, (await svc.createWorkflow(biz, owner, 'q', { version: 1, trigger: 'qualifying_purchase', maxRunsPerCustomer: 100, steps: [{ id: 'b', type: 'action', action: 'grant_bonus_points', points: 1 }] })).id)).id;
    // Bulk: 540 confirmed purchases recorded between 2h and ~1h50m before NOW, in a deterministic order.
    for (let i = 0; i < CUSTOMERS; i += 1) {
      await admin.query(
        `INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
         SELECT $1,$2,$3,$4, gen_random_uuid()::text, 5.000, 'confirmed', $5::timestamptz + (g * interval '1 second'), $5::timestamptz + ((g * 6 + $6) * interval '1 second')
         FROM generate_series(1, $7) g`,
        [biz, customers[i], memberships[i], accounts[i], new Date(NOW.getTime() - 2 * 3600_000), i, PER_CUSTOMER],
      );
    }
  });
  afterAll(async () => { await admin.end(); await admin2.end(); });

  it('drains a 540-event backlog across bounded batches and sweeps without skipping any event', async () => {
    const sweeps: number[] = [];
    let remains = true;
    for (let i = 0; i < 10 && remains; i += 1) {
      const r = await ingestPurchasesDurable(db, svc, biz, `w-${i}`, NOW, { batchSize: 100, maxBatches: 2 });
      expect(r.outcome).toBe('processed');
      expect(r.purchases).toBeLessThanOrEqual(200);
      sweeps.push(r.purchases); remains = r.backlogRemains;
    }
    expect(sweeps.reduce((a, b) => a + b, 0)).toBe(CUSTOMERS * PER_CUSTOMER);
    expect(sweeps.length).toBeGreaterThan(1);
    expect(await runCount()).toBe(CUSTOMERS * PER_CUSTOMER);
    const cp = await checkpoint();
    expect(Number(cp.processed_total)).toBe(CUSTOMERS * PER_CUSTOMER);
    expect(cp.lease_owner).toBeNull();
    // Nothing new: the next sweep is a no-op and starts nothing.
    const idle = await ingestPurchasesDurable(db, svc, biz, 'w-idle', NOW);
    expect(idle).toMatchObject({ outcome: 'processed', purchases: 0, started: 0 });
  });

  it('a purchase recorded late (old occurred_at, new created_at) is still picked up', async () => {
    const late = (await admin.query(
      `INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
       VALUES ($1,$2,$3,$4,gen_random_uuid()::text,7.000,'confirmed',$5,$6) RETURNING id`, [biz, customers[0], memberships[0], accounts[0], new Date(NOW.getTime() - 10 * 86_400_000), new Date(NOW.getTime() - 5 * 60_000)])).rows[0].id as string;
    // customer 0 already has 90 runs; the 100-run cap still allows this one
    const before = await runCount();
    const r = await ingestPurchasesDurable(db, svc, biz, 'w-late', NOW);
    expect(r.purchases).toBe(1);
    expect(await runCount()).toBe(before + 1);
    expect((await admin.query('SELECT 1 FROM automation_runs WHERE workflow_id=$1 AND source_event_id=$2', [wf, `purchase:${late}`])).rowCount).toBe(1);
  });

  it('settle delay: a purchase younger than the settle window is left for the next sweep, then picked up', async () => {
    await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
      VALUES ($1,$2,$3,$4,gen_random_uuid()::text,4.000,'confirmed',$5,$5)`, [biz, customers[1], memberships[1], accounts[1], new Date(NOW.getTime() - 10_000)]);
    expect((await ingestPurchasesDurable(db, svc, biz, 'w-s1', NOW)).purchases).toBe(0);
    expect((await ingestPurchasesDurable(db, svc, biz, 'w-s2', new Date(NOW.getTime() + 120_000))).purchases).toBe(1);
  });

  it('refunded and reversed purchases never start runs', async () => {
    for (const st of ['refunded', 'reversed']) {
      await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
        VALUES ($1,$2,$3,$4,gen_random_uuid()::text,9.000,$5,$6,$6)`, [biz, customers[2], memberships[2], accounts[2], st, new Date(NOW.getTime() - 3600_000)]);
    }
    const before = await runCount();
    await ingestPurchasesDurable(db, svc, biz, 'w-r', new Date(NOW.getTime() + 600_000));
    expect(await runCount()).toBe(before);
  });

  it('concurrent sweeps on one business: never overlap, every event read once, no run duplicated', async () => {
    const created = new Date(NOW.getTime() + 300_000); // after the cursor in insertion order (the cursor follows created_at, so rows are never written behind it)
    for (let i = 0; i < 30; i += 1) {
      await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
        VALUES ($1,$2,$3,$4,gen_random_uuid()::text,6.000,'confirmed',$5,$5)`, [biz, customers[3], memberships[3], accounts[3], new Date(created.getTime() + i)]);
    }
    const before = await runCount();
    const later = new Date(NOW.getTime() + 900_000);
    const [a, b] = await Promise.all([ingestPurchasesDurable(db, svc, biz, 'cw-a', later), ingestPurchasesDurable(db2, svc2, biz, 'cw-b', later)]);
    // Either one worker was refused the lease, or they ran back to back; in both cases every event is read exactly once and nothing is duplicated.
    expect([a.outcome, b.outcome]).not.toContain('failed');
    expect(a.purchases + b.purchases).toBe(30);
    expect(await runCount()).toBe(before + 10); // customer 3 has 90 runs, capped at 100 by maxRunsPerCustomer
    const dupes = (await admin.query('SELECT idempotency_key FROM automation_runs WHERE workflow_id=$1 GROUP BY idempotency_key HAVING count(*)>1', [wf])).rowCount;
    expect(dupes).toBe(0);
  });

  it('failure and recovery: the cursor is not advanced, backoff blocks an immediate retry, then the replay is idempotent', async () => {
    await admin.query(`INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at, created_at)
      SELECT $1,$2,$3,$4,gen_random_uuid()::text,8.000,'confirmed',$5,$5 FROM generate_series(1,5)`, [biz, customers[4], memberships[4], accounts[4], new Date(NOW.getTime() + 1000_000)]);
    const t = new Date(NOW.getTime() + 2000_000);
    const before = await checkpoint();
    let calls = 0;
    const flaky = Object.create(svc) as AutomationService;
    flaky.recordEvent = async (...args: Parameters<AutomationService['recordEvent']>) => { calls += 1; if (calls === 3) throw new Error('simulated crash\nwith detail'); return svc.recordEvent(...args); };
    const failed = await ingestPurchasesDurable(db, flaky, biz, 'f-1', t);
    expect(failed.outcome).toBe('failed');
    expect(failed.error).not.toContain('\n');
    const afterFail = await checkpoint();
    expect(afterFail.cursor_event_id).toBe(before.cursor_event_id); // cursor did not pass the failing batch
    expect(afterFail.consecutive_failures).toBe(1);
    expect(afterFail.lease_owner).toBeNull();
    expect(afterFail.last_error).toContain('simulated crash');
    expect((await ingestPurchasesDurable(db, svc, biz, 'f-2', t)).outcome).toBe('lease_held_or_backoff'); // still backing off
    const recovered = await ingestPurchasesDurable(db, svc, biz, 'f-3', new Date(t.getTime() + 61_000));
    expect(recovered.outcome).toBe('processed');
    expect(recovered.purchases).toBe(5);
    expect(recovered.duplicates).toBeGreaterThanOrEqual(2); // the events recorded before the crash were replayed, not duplicated
    const cp = await checkpoint();
    expect(cp.consecutive_failures).toBe(0);
    expect(cp.last_error).toBeNull();
    const dupes = (await admin.query('SELECT idempotency_key FROM automation_runs WHERE workflow_id=$1 GROUP BY idempotency_key HAVING count(*)>1', [wf])).rowCount;
    expect(dupes).toBe(0);
  });

  it('an expired lease from a dead worker is taken over; a live lease is respected', async () => {
    const t = new Date(NOW.getTime() + 5000_000);
    await admin.query("UPDATE automation_ingest_checkpoints SET lease_owner='dead', lease_until=$2 WHERE business_id=$1", [biz, new Date(t.getTime() + 60_000)]);
    expect((await ingestPurchasesDurable(db, svc, biz, 'takeover-1', t)).outcome).toBe('lease_held_or_backoff');
    await admin.query("UPDATE automation_ingest_checkpoints SET lease_until=$2 WHERE business_id=$1", [biz, new Date(t.getTime() - 1)]);
    expect((await ingestPurchasesDurable(db, svc, biz, 'takeover-2', t)).outcome).toBe('processed');
  });

  it('the cursor can never move backwards, and checkpoint rows are never deleted', async () => {
    await expect(admin.query("UPDATE automation_ingest_checkpoints SET cursor_created_at='2000-01-01', cursor_event_id=gen_random_uuid() WHERE business_id=$1", [biz])).rejects.toThrow(/never moves backwards/);
    await expect(admin.query('DELETE FROM automation_ingest_checkpoints WHERE business_id=$1', [biz])).rejects.toThrow(/never deleted/);
  });

  it('is tenant-scoped: another business gets its own checkpoint and sees none of these purchases', async () => {
    const r = await ingestPurchasesDurable(db, svc, bizOther, 'other', new Date(NOW.getTime() + 9000_000));
    expect(r).toMatchObject({ outcome: 'processed', purchases: 0, started: 0 });
    expect(Number((await checkpoint(bizOther)).processed_total)).toBe(0);
  });
});
