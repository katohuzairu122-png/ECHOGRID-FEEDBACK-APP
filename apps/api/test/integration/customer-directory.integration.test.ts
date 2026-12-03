import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { CustomerDirectoryService } from '../../src/customer-relationships/customer-directory.service';
import { appDbOf } from '../helpers/runtime-db';

/** CONT-03: the directory is tenant-scoped, counts confirmed purchases only, and exposes no contact details. */
describe.skipIf(!process.env.DATABASE_URL)('customer directory (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let dir: CustomerDirectoryService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string;
  let bizB: string;
  let branchA: string;
  let ownerId: string;
  const members: Record<string, { customerId: string; membershipId: string; accountId: string }> = {};

  async function member(label: string, business: string, fullName: string, displayName?: string) {
    const customer = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, email: `${label}-${run}@example.test`, fullName } as never);
    if (displayName) await admin.query(`update customers set display_name=$1 where id=$2`, [displayName, customer.id]);
    const membership = await repos.customerMemberships.create({ customerId: customer.id, businessId: business, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'dir' });
    const account = await repos.loyaltyAccounts.create({ customerId: customer.id, businessId: business, membershipId: membership.id });
    members[label] = { customerId: customer.id, membershipId: membership.id, accountId: account.id };
    return members[label]!;
  }
  async function purchase(label: string, business: string, amount: string, status: string, key: string) {
    const m = members[label]!;
    await admin.query(
      `insert into loyalty_purchase_events (business_id, branch_id, customer_id, membership_id, loyalty_account_id, idempotency_key, channel, qualifying_amount, payment_status)
       values ($1,$2,$3,$4,$5,$6,'branch',$7,$8)`,
      [business, branchA, m.customerId, m.membershipId, m.accountId, `${key}-${run}`, amount, status],
    );
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    dir = new CustomerDirectoryService(appDbOf(db));
    ownerId = (await repos.users.create({ email: `dir-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    bizA = (await new BusinessService(appDbOf(db)).createBusiness({ name: `DIR A ${run}` } as never, ownerId)).businessId;
    bizB = (await new BusinessService(appDbOf(db)).createBusiness({ name: `DIR B ${run}` } as never, ownerId)).businessId;
    branchA = (await repos.branches.create({ businessId: bizA, name: 'Main', slug: `dir-${run}` })).id;
    await member('ana', bizA, 'Ana Full', 'Ana D');
    await member('bob', bizA, 'Bob Plain');
    await member('cy', bizA, 'Cy Noorders');
    await member('zed', bizB, 'Zed Other');
    await purchase('ana', bizA, '10.500', 'confirmed', 'a1');
    await purchase('ana', bizA, '2.250', 'confirmed', 'a2');
    await purchase('ana', bizA, '99.000', 'reversed', 'a3');
    await purchase('ana', bizA, '50.000', 'refunded', 'a4');
    await purchase('bob', bizA, '1.000', 'confirmed', 'b1');
  });
  afterAll(async () => { await admin.end(); });

  it('lists only this business members, never another business', async () => {
    const list = await dir.list(bizA);
    expect(list.map((e) => e.customerId).sort()).toEqual([members.ana!.customerId, members.bob!.customerId, members.cy!.customerId].sort());
    expect(list.some((e) => e.customerId === members.zed!.customerId)).toBe(false);
  });
  it('counts confirmed purchases only, with exact three-decimal totals', async () => {
    const ana = await dir.get(bizA, members.ana!.membershipId);
    expect(ana.purchases.count).toBe(2);
    expect(ana.purchases.total).toBe('12.750');
    expect(ana.purchases.lastAt).toBeInstanceOf(Date);
    const cy = await dir.get(bizA, members.cy!.membershipId);
    expect(cy.purchases).toEqual({ count: 0, total: '0', firstAt: null, lastAt: null });
  });
  it('prefers the display name and exposes no contact details', async () => {
    const ana = await dir.get(bizA, members.ana!.membershipId);
    expect(ana.name).toBe('Ana D');
    const bob = await dir.get(bizA, members.bob!.membershipId);
    expect(bob.name).toBe('Bob Plain');
    const text = JSON.stringify(await dir.list(bizA));
    expect(text).not.toMatch(/@example\.test/);
    expect(text).not.toMatch(/\+1556/);
    expect(Object.keys(ana).sort()).toEqual(['avatarKey', 'customerId', 'joinedAt', 'loyalty', 'membershipId', 'name', 'purchases', 'status']);
  });
  it('treats another business membership as not found', async () => {
    await expect(dir.get(bizA, members.zed!.membershipId)).rejects.toMatchObject({ status: 404 });
    await expect(dir.get(bizB, members.ana!.membershipId)).rejects.toMatchObject({ status: 404 });
  });
  it('searches literally (wildcards are not patterns) and pages safely', async () => {
    expect((await dir.list(bizA, { search: 'bob' })).map((e) => e.membershipId)).toEqual([members.bob!.membershipId]);
    expect(await dir.list(bizA, { search: '%' })).toEqual([]);
    expect(await dir.list(bizA, { search: '_ob' })).toEqual([]);
    expect(await dir.list(bizA, { limit: 1 })).toHaveLength(1);
    expect(await dir.list(bizA, { limit: 100000, offset: -5 })).toHaveLength(3);
    await expect(dir.list(bizA, { search: 'x'.repeat(61) })).rejects.toMatchObject({ status: 400 });
  });
  it('filters by membership status', async () => {
    await admin.query(`update business_customer_memberships set status='left' where id=$1`, [members.cy!.membershipId]);
    expect((await dir.list(bizA, { status: 'left' })).map((e) => e.membershipId)).toEqual([members.cy!.membershipId]);
    expect(await dir.list(bizA, { status: 'active' })).toHaveLength(2);
  });
});
