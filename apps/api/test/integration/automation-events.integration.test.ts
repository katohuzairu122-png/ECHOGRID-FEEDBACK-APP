import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { AutomationService } from '../../src/automation/automation.service';
import { appDbOf } from '../helpers/runtime-db';

const T0 = new Date('2026-12-03T10:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

describe.skipIf(!process.env.DATABASE_URL)('automation events from purchases (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let svc: AutomationService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string; let bizB: string; let owner: string; let c1: string; let c2: string;
  let wfFirst: string; let wfQualifying: string;
  const accounts: Record<string, string> = {};

  async function purchase(biz: string, customerId: string, amount: string, minute: number, status = 'confirmed') {
    const m = (await admin.query('SELECT id FROM business_customer_memberships WHERE business_id=$1 AND customer_id=$2', [biz, customerId])).rows[0].id as string;
    accounts[`${biz}${customerId}`] ??= (await admin.query('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [customerId, biz, m])).rows[0].id as string;
    return (await admin.query("INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status, occurred_at) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7,$8) RETURNING id", [biz, customerId, m, accounts[`${biz}${customerId}`], crypto.randomUUID(), amount, status, at(minute)])).rows[0].id as string;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new AutomationService(appDbOf(db));
    owner = (await repos.users.create({ email: `ae-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `AE A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `AE B ${run}` } as never, owner)).businessId;
    const mk = async (label: string, biz: string) => {
      const c = await repos.customers.create({ phone: `+1559${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
      await repos.customerMemberships.create({ customerId: c.id, businessId: biz, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
      return c.id;
    };
    c1 = await mk('c1', bizA); c2 = await mk('c2', bizB);
    const bonus = { id: 'b1', type: 'action', action: 'grant_bonus_points', points: 5 } as const;
    wfFirst = (await svc.enable(bizA, (await svc.createWorkflow(bizA, owner, 'first', { version: 1, trigger: 'first_purchase', maxRunsPerCustomer: 5, steps: [bonus] })).id)).id;
    wfQualifying = (await svc.enable(bizA, (await svc.createWorkflow(bizA, owner, 'qual', { version: 1, trigger: 'qualifying_purchase', maxRunsPerCustomer: 5, steps: [{ id: 'c', type: 'condition', check: 'purchase_amount_at_least', amount: '10.000' }, bonus] })).id)).id;
  });
  afterAll(async () => { await admin.end(); });

  it('confirmed purchases start runs once; first_purchase only for the first; re-reading starts nothing new', async () => {
    await purchase(bizA, c1, '12.500', 1);
    await purchase(bizA, c1, '3.000', 2);
    await purchase(bizA, c1, '99.000', 3, 'refunded');
    const first = await svc.ingestPurchases(bizA, at(0), at(10));
    expect(first.purchases).toBe(2); // the refunded purchase is not even read
    expect(first.started).toBe(3); // qualifying x2 + first_purchase x1
    expect((await svc.listRuns(bizA, wfFirst))).toHaveLength(1);
    expect((await svc.listRuns(bizA, wfQualifying))).toHaveLength(2);
    const again = await svc.ingestPurchases(bizA, at(0), at(10));
    expect(again.started).toBe(0);
    expect(again.duplicates).toBe(3);
    expect((await svc.listRuns(bizA, wfQualifying))).toHaveLength(2);
  });

  it('events never cross businesses and the enabled-business list includes only businesses with enabled workflows', async () => {
    await purchase(bizB, c2, '50.000', 4);
    expect((await svc.ingestPurchases(bizB, at(0), at(10))).started).toBe(0); // B has no enabled workflow
    const ids = await svc.businessesWithEnabledWorkflows();
    expect(ids).toContain(bizA);
    expect(ids).not.toContain(bizB);
  });

  it('the purchase amount condition sees exact thousandths: only the 12.500 purchase passes the 10.000 threshold', async () => {
    await svc.runDue(at(20), async () => ({ ok: true }), 50);
    const runs = await svc.listRuns(bizA, wfQualifying);
    const outcomes = await Promise.all(runs.map(async (r) => ({ status: r.status, steps: (await svc.stepsOf(bizA, r.id)).map((s) => s.outcome) })));
    expect(outcomes.filter((o) => o.status === 'completed')).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === 'stopped')).toHaveLength(1);
  });
});
