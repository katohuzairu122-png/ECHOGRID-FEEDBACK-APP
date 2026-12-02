import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { RfmConfigService, hashConfig } from '../../src/customer-intelligence/rfm-config.service';
import { appDbOf } from '../helpers/runtime-db';

const CONFIG = {
  version: 1,
  recencyDayBounds: [30, 90],
  frequencyBounds: [2, 5],
  monetaryBounds: ['10.000', '50.000'],
  rules: [
    { segment: 'champions', recency: { min: 3 }, frequency: { min: 2 }, monetary: { min: 3 } },
    { segment: 'loyal', frequency: { min: 2 } },
    { segment: 'new', firstPurchaseWithinDays: 30 },
  ],
};
const AS_OF = new Date('2026-12-01T00:00:00Z');

describe.skipIf(!process.env.DATABASE_URL)('RFM configuration and evaluation (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let svc: RfmConfigService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string;
  let bizB: string;
  let branchA: string;
  let ownerId: string;
  const m: Record<string, { customerId: string; membershipId: string; accountId: string }> = {};

  async function member(label: string, business: string) {
    const c = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
    const ms = await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'rfm' });
    const a = await repos.loyaltyAccounts.create({ customerId: c.id, businessId: business, membershipId: ms.id });
    m[label] = { customerId: c.id, membershipId: ms.id, accountId: a.id };
  }
  async function buy(label: string, business: string, amount: string, daysAgo: number, status: string, key: string) {
    const x = m[label]!;
    await admin.query(
      `insert into loyalty_purchase_events (business_id, branch_id, customer_id, membership_id, loyalty_account_id, idempotency_key, channel, qualifying_amount, payment_status, occurred_at)
       values ($1,$2,$3,$4,$5,$6,'branch',$7,$8,$9)`,
      [business, branchA, x.customerId, x.membershipId, x.accountId, `${key}-${run}`, amount, status, new Date(AS_OF.getTime() - daysAgo * 86_400_000)],
    );
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new RfmConfigService(appDbOf(db));
    ownerId = (await repos.users.create({ email: `rfm-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    bizA = (await new BusinessService(appDbOf(db)).createBusiness({ name: `RFM A ${run}` } as never, ownerId)).businessId;
    bizB = (await new BusinessService(appDbOf(db)).createBusiness({ name: `RFM B ${run}` } as never, ownerId)).businessId;
    branchA = (await repos.branches.create({ businessId: bizA, name: 'Main', slug: `rfm-${run}` })).id;
    await member('champ', bizA); await member('onlyreversed', bizA); await member('fresh', bizA); await member('other', bizB);
    for (const [i, d] of [1, 5, 10, 20].entries()) await buy('champ', bizA, '20.000', d, 'confirmed', `c${i}`);
    await buy('onlyreversed', bizA, '99.000', 2, 'reversed', 'r1');
    await buy('onlyreversed', bizA, '99.000', 3, 'refunded', 'r2');
    await buy('fresh', bizA, '5.000', 4, 'confirmed', 'f1');
  });
  afterAll(async () => { await admin.end(); });

  it('stores a validated draft as version 1 with a stable hash; invalid input stores nothing', async () => {
    const row = await svc.createDraft(bizA, ownerId, CONFIG);
    expect(row.version).toBe(1);
    expect(row.status).toBe('draft');
    expect(row.configHash).toBe(await hashConfig({ ...CONFIG, rules: CONFIG.rules }));
    await expect(svc.createDraft(bizA, ownerId, { ...CONFIG, rules: [] })).rejects.toMatchObject({ code: 'RFM_CONFIG_INVALID', status: 422 });
    await expect(svc.createDraft(bizA, ownerId, { ...CONFIG, recencyDayBounds: [] })).rejects.toMatchObject({ code: 'RFM_CONFIG_INVALID' });
    await expect(svc.createDraft(bizA, ownerId, 'nope')).rejects.toMatchObject({ code: 'RFM_CONFIG_INVALID' });
    expect((await svc.list(bizA)).length).toBe(1);
  });

  it('has no segmentation until a configuration is active (never a default)', async () => {
    await expect(svc.evaluateActive(bizA, AS_OF)).rejects.toMatchObject({ code: 'RFM_NOT_CONFIGURED', status: 409 });
  });

  it('activates one version at a time, archiving the previous one', async () => {
    const first = (await svc.list(bizA))[0]!;
    const active = await svc.activate(bizA, first.id);
    expect(active.status).toBe('active');
    const second = await svc.createDraft(bizA, ownerId, { ...CONFIG, version: 2 });
    expect(second.version).toBe(2);
    await svc.activate(bizA, second.id);
    expect((await svc.get(bizA, first.id)).status).toBe('archived');
    expect((await svc.active(bizA))!.id).toBe(second.id);
    await expect(svc.activate(bizA, first.id)).rejects.toMatchObject({ code: 'RFM_NOT_DRAFT' });
    expect(Number((await admin.query(`select count(*)::int n from business_rfm_configs where business_id=$1 and status='active'`, [bizA])).rows[0].n)).toBe(1);
  });

  it('evaluates confirmed purchases only: reversed and refunded customers are not counted', async () => {
    const { distribution, customers } = await svc.evaluateActive(bizA, AS_OF);
    const byId = new Map(customers.map((c) => [c.membershipId, c.result]));
    expect(byId.has(m.onlyreversed!.membershipId)).toBe(false);
    expect(byId.get(m.champ!.membershipId)).toMatchObject({ frequency: 4, monetary: '80.000', segment: 'champions' });
    expect(byId.get(m.fresh!.membershipId)).toMatchObject({ frequency: 1, monetary: '5.000', segment: 'new' });
    expect(distribution.counts.champions).toBe(1);
    expect(distribution.customers).toBe(2);
    expect(JSON.stringify(distribution)).not.toMatch(/bigint/);
  });

  it('is tenant scoped: another business sees none of these customers and has no active configuration', async () => {
    await expect(svc.evaluateActive(bizB, AS_OF)).rejects.toMatchObject({ code: 'RFM_NOT_CONFIGURED' });
    const preview = await svc.evaluate(bizB, CONFIG, AS_OF);
    expect(preview.customers).toEqual([]);
    await expect(svc.get(bizB, (await svc.active(bizA))!.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.activate(bizB, (await svc.list(bizA))[0]!.id)).rejects.toMatchObject({ status: 404 });
  });

  it('honours a look-back window and ignores purchases after the as-of instant', async () => {
    const windowed = await svc.evaluate(bizA, { ...CONFIG, lookbackDays: 7 }, AS_OF);
    expect(windowed.customers.find((c) => c.membershipId === m.champ!.membershipId)!.result.frequency).toBe(2);
    const earlier = await svc.evaluate(bizA, CONFIG, new Date(AS_OF.getTime() - 15 * 86_400_000));
    expect(earlier.customers.map((c) => c.membershipId)).toEqual([m.champ!.membershipId]);
  });

  it('database guard: content is immutable, no revival, no delete or truncate', async () => {
    const cur = (await svc.active(bizA))!;
    await expect(admin.query(`update business_rfm_configs set config='{}'::jsonb where id=$1`, [cur.id])).rejects.toThrow(/immutable/);
    await expect(admin.query(`update business_rfm_configs set version=99 where id=$1`, [cur.id])).rejects.toThrow(/immutable/);
    const archived = (await svc.list(bizA)).find((r) => r.status === 'archived')!;
    await expect(admin.query(`update business_rfm_configs set status='active', archived_at=null, activated_at=now() where id=$1`, [archived.id])).rejects.toThrow(/revived/);
    await expect(admin.query(`update business_rfm_configs set status='draft', activated_at=null where id=$1`, [cur.id])).rejects.toThrow(/return to draft/);
    await expect(admin.query(`delete from business_rfm_configs where id=$1`, [cur.id])).rejects.toThrow(/never deleted/);
    await expect(admin.query(`truncate business_rfm_configs`)).rejects.toThrow(/never deleted/);
  });

  it('a second active version for one business is refused by the database', async () => {
    const draft = await svc.createDraft(bizA, ownerId, { ...CONFIG, version: 3 });
    await expect(admin.query(`update business_rfm_configs set status='active', activated_at=now() where id=$1`, [draft.id])).rejects.toMatchObject({ constraint: 'business_rfm_configs_one_active_uq' });
  });
});
