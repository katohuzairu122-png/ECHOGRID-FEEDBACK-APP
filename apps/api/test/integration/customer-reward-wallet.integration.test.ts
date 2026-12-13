import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { signAccessToken } from '../../src/auth/jwt';
import { BusinessService } from '../../src/businesses/business.service';
import type { Bindings } from '../../src/config/env';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';
import { buildDb } from '../../src/db/client';
import { errorHandler } from '../../src/lib/error-handler';
import { loyaltyCustomerRoutes } from '../../src/loyalty/loyalty-customer.routes';
import { submitAccountReport, reviewAccountReport, listAccountReports, getAccountReportForReview } from '../../src/loyalty/account-report.service';
import { businessAccountRewards } from '../../src/loyalty/customer-reward-wallet.service';
import { LoyaltyRedemptionService } from '../../src/loyalty/loyalty-redemption.service';
import { redeemAccountEntitlement } from '../../src/loyalty/programs/entitlement.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { createRepositories } from '../../src/repositories';

const DATABASE_URL = process.env.DATABASE_URL;
if (DATABASE_URL && !['localhost', '127.0.0.1'].includes(new URL(DATABASE_URL).hostname)) {
  throw new Error('Customer wallet acceptance requires disposable loopback PostgreSQL.');
}

const secret = 'customer-reward-wallet-test-fixture-only';
const staffSecret = 'distinct-staff-test-fixture-only';
const url = '/api/v1/loyalty/me/reward-wallet';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/loyalty/me', loyaltyCustomerRoutes);
app.onError(errorHandler);

async function browse(token?: string, query = '', method = 'GET') {
  const background: Promise<unknown>[] = [];
  const response = await app.request(url + query, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} }, {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? DATABASE_URL },
    CUSTOMER_JWT_SECRET: secret,
    JWT_ACCESS_SECRET: staffSecret,
    CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings, {
    waitUntil: (p: Promise<unknown>) => { background.push(p); },
    passThroughOnException: () => {},
    props: {},
  });
  await Promise.all(background);
  const body = response.headers.get('Content-Type')?.includes('application/json')
    ? await response.json() as { data?: CustomerRewardWalletDto } : {};
  return { status: response.status, cache: response.headers.get('Cache-Control'), body };
}

describe.skipIf(!DATABASE_URL)('customer reward wallet (real HTTP and PostgreSQL)', () => {
  const run = randomUUID().slice(0, 8);
  const tag = `wallet-${run}`;
  let client: Client;
  let repos: ReturnType<typeof createRepositories>;
  let programmes: LoyaltyProgramService;
  let ownerId: string;
  let businessA: string;
  let businessB: string;
  let branchA: string;
  let customerId: string;
  let otherCustomerId: string;
  let accountA: string;
  let accountB: string;
  let memberA: string;
  let rewardFree: string;
  let couponCode: string;
  let earnedId: string;
  let oldProgramme: string;
  let currentProgramme: string;
  let token: string;
  let otherToken: string;
  let emptyToken: string;

  async function addMember(person: string, businessId: string, points = 0) {
    const member = await repos.customerMemberships.create({
      customerId: person, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: tag,
    });
    const account = await repos.loyaltyAccounts.create({ customerId: person, businessId, membershipId: member.id, points });
    return { member: member.id, account: account.id };
  }

  beforeAll(async () => {
    client = new Client({ connectionString: DATABASE_URL });
    await client.connect();
    const db = buildDb(client);
    repos = createRepositories(db);
    programmes = new LoyaltyProgramService(db);
    ownerId = (await repos.users.create({ email: `${tag}@example.test`, passwordHash: 'fixture-only', fullName: tag, status: 'active' })).id;
    const services = new BusinessService(db);
    businessA = (await services.createBusiness({ name: `Alpha ${tag}` } as never, ownerId)).businessId;
    businessB = (await services.createBusiness({ name: `Beta ${tag}` } as never, ownerId)).businessId;
    branchA = (await repos.branches.create({ businessId: businessA, name: 'Main shop', addressLine1: '10 Synthetic Street', slug: `${tag}-main` })).id;
    await repos.branches.create({ businessId: businessA, name: 'Other active shop', slug: `${tag}-other` });
    await repos.branches.create({ businessId: businessA, name: 'Archived shop', status: 'archived', slug: `${tag}-closed` });
    await repos.branches.create({ businessId: businessB, name: 'Foreign shop', slug: `${tag}-foreign` });
    const newCustomer = async () => (await repos.customers.create({ phone: `+1586${Math.floor(Math.random() * 9_000_000 + 1_000_000)}` })).id;
    customerId = await newCustomer();
    otherCustomerId = await newCustomer();
    token = await signCustomerAccessToken(customerId, secret);
    otherToken = await signCustomerAccessToken(otherCustomerId, secret);
    emptyToken = await signCustomerAccessToken(await newCustomer(), secret);
    ({ account: accountA, member: memberA } = await addMember(customerId, businessA, 40));
    ({ account: accountB } = await addMember(customerId, businessB));
    const outsider = await addMember(otherCustomerId, businessA, 999);
    const createPoints = (name: string, pointsCost: number, clauses: Partial<Parameters<typeof repos.loyaltyRewards.create>[0]> = {}) =>
      repos.loyaltyRewards.create({ businessId: businessA, name, pointsCost, status: 'active', ...clauses });
    await createPoints('At threshold', 40, { branchId: branchA });
    await createPoints('Affordable option', 20);
    await createPoints('Proof applies', 15, { requireVisitVerification: true });
    await createPoints('Not enough', 60);
    await createPoints('Past offer', 10, { expiryDate: new Date(Date.now() - 3600_000) });
    await createPoints('Future offer', 10, { startDate: new Date(Date.now() + 3600_000) });
    await createPoints('Not published', 10, { status: 'inactive' });
    await repos.loyaltyRewards.create({ businessId: businessB, name: 'No points yet', pointsCost: 10 });
    rewardFree = (await repos.loyaltyRewards.create({ businessId: businessA, name: 'Gift coffee', type: 'free_item', branchId: branchA, status: 'active' })).id;

    const activate = async (input: Parameters<LoyaltyProgramService['createDraft']>[2]) => {
      const found = await programmes.createDraft(businessA, ownerId, input);
      await programmes.validate(businessA, ownerId, found.id);
      await programmes.activate(businessA, ownerId, found.id);
      return found.id;
    };
    oldProgramme = await activate({ type: 'LP-01', config: { stampThreshold: 3, rewardId: rewardFree, stampExpiryDays: 30, resetPolicy: 'on_completion' } });
    await client.query(
      `insert into loyalty_program_progress (business_id, program_id, loyalty_account_id, customer_id, counters) values ($1, $2, $3, $4, '{"stamps":2,"cycle":1}')`,
      [businessA, oldProgramme, accountA, customerId],
    );
    currentProgramme = await activate({ type: 'LP-02', config: { pointsPerPurchase: 10, minimumPurchaseAmount: '5.00' } });

    const insertEarned = async (account: string, label: string, status: string, expiry: Date | null) => {
      const { rows } = await client.query<{ id: string }>(
        `insert into loyalty_program_entitlements (business_id, program_id, program_version, loyalty_account_id, reward_id, source_key, status, expires_at)
         values ($1, $2, 1, $3, $4, $5, $6, $7) returning id`,
        [businessA, oldProgramme, account, rewardFree, label, status, expiry],
      );
      return rows[0]!.id;
    };
    earnedId = await insertEarned(accountA, 'current-reward', 'available', new Date(Date.now() + 43200_000));
    await insertEarned(accountA, 'past-reward', 'available', new Date(Date.now() - 1000));
    const reversed = await insertEarned(accountA, 'reversed-reward', 'available', null);
    await client.query(`update loyalty_program_entitlements set status='reversed' where id=$1`, [reversed]);
    await insertEarned(outsider.account, 'not-this-customer', 'available', null);
    const service = new LoyaltyRedemptionService(db);
    const issued = await service.issue(customerId, businessA, rewardFree);
    couponCode = issued.redemptionCode;
    const confirmed = await service.issue(customerId, businessA, rewardFree);
    await service.confirmRedemption(businessA, confirmed.redemptionCode, branchA);
  });

  afterAll(async () => { await client?.end(); });

  const current = async () => {
    const reply = await browse(token);
    expect(reply.status).toBe(200);
    return reply.body.data!;
  };

  it('requires a customer session, scopes queries and serves private no-store', async () => {
    expect((await browse()).status).toBe(401);
    expect((await browse(await signAccessToken(ownerId, staffSecret))).status).toBe(401);
    expect((await browse(token, '?offset=-1')).status).toBe(400);
    expect((await browse(token, '?offset=100001')).status).toBe(400);
    expect((await browse(token, '', 'POST')).status).toBe(404);
    const scoped = await browse(token, `?customerId=${otherCustomerId}&businessId=${businessB}`);
    expect(scoped.cache).toBe('private, no-store');
    expect(scoped.body.data?.businesses.map((b) => b.points)).toEqual([40, 0]);
    expect((await browse(otherToken)).body.data?.businesses.map((b) => b.points)).toEqual([999]);
    expect((await browse(emptyToken)).body.data).toEqual({ businesses: [], hasMore: false });
    expect(JSON.stringify(scoped.body)).not.toContain(otherCustomerId);
    expect(JSON.stringify(scoped.body.data?.businesses[0])).not.toContain('Foreign shop');
    expect(JSON.stringify((await browse(otherToken)).body)).not.toContain('Foreign shop');
  });

  it('uses separate balances, published options, eligibility, locations and sequential programme attribution', async () => {
    const [a, b] = (await current()).businesses;
    expect(a?.businessId).toBe(businessA);
    expect(b?.businessId).toBe(businessB);
    expect(a?.programme?.programme?.type).toBe('LP-02');
    expect(a?.previousProgrammes).toEqual([expect.objectContaining({
      id: oldProgramme, frozenAt: expect.any(String),
      snapshot: expect.objectContaining({
        programme: expect.objectContaining({ view: expect.objectContaining({ kind: 'stamps', stamps: 2, threshold: 3 }) }),
        imageSlots: [],
      }),
    })]);
    expect(a?.previousProgrammes.map((p) => p.id)).not.toContain(currentProgramme);
    const offers = Object.fromEntries(a!.offers.map((r) => [r.name, r]));
    expect(offers['At threshold']).toMatchObject({ state: 'ready', places: { scope: 'restricted', branches: [{ name: 'Main shop', address: ['10 Synthetic Street'] }] } });
    expect(offers['Affordable option']).toMatchObject({ state: 'ready', places: { scope: 'all', branches: expect.arrayContaining([expect.objectContaining({ name: 'Other active shop' })]) } });
    expect(JSON.stringify(offers)).not.toContain('Archived shop');
    expect(offers['Proof applies']?.state).toBe('affordable');
    expect(offers['Not enough']?.state).toBe('locked');
    expect(offers['Past offer']?.state).toBe('expired');
    expect(offers['Future offer']?.state).toBe('unavailable');
    expect(offers['Not published']).toBeUndefined();
    expect(b?.offers[0]?.state).toBe('locked');
  });

  it('separates available, issued, redeemed, expired and reversed; never returns credentials or mutates on read', async () => {
    const first = await current();
    const second = await current();
    expect(first).toEqual(second);
    const sameCostOffers = first.businesses[0]!.offers.filter((offer) => offer.pointsCost === 10);
    expect(sameCostOffers).toHaveLength(2);
    const tiedIds = sameCostOffers.map((offer) => offer.id);
    expect(tiedIds).toEqual([...tiedIds].sort());
    const records = first.businesses[0]!.records;
    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'programme', state: 'available', canVisit: true, programmeType: 'LP-01' }),
      expect.objectContaining({ source: 'programme', state: 'reversed', canVisit: false }),
      expect.objectContaining({ source: 'programme', state: 'expired', canVisit: false }),
      expect.objectContaining({ source: 'coupon', state: 'issued', canVisit: true, redeemedAt: null }),
      expect.objectContaining({ source: 'coupon', state: 'redeemed', canVisit: false, redeemedAt: expect.any(String) }),
    ]));
    expect(JSON.stringify(first)).not.toContain(earnedId);
    expect(JSON.stringify(first)).not.toContain(couponCode);
    expect((await repos.loyaltyAccounts.findById(accountA, businessA))?.points).toBe(40);
    expect((await repos.loyaltyAccounts.findById(accountB, businessB))?.points).toBe(0);
  });

  it('does not imply redeemability for suspended memberships or unavailable businesses', async () => {
    await client.query(`update business_customer_memberships set status='suspended' where id=$1`, [memberA]);
    await client.query(`update businesses set status='suspended' where id=$1`, [businessB]);
    try {
      const [a, b] = (await current()).businesses;
      expect(a?.canRedeem).toBe(false);
      expect(a?.offers.some((r) => r.state === 'ready')).toBe(false);
      expect(a?.records.some((r) => r.canVisit)).toBe(false);
      expect(a?.records.some((r) => r.state === 'redeemed')).toBe(true);
      expect(b).toMatchObject({ businessAvailable: false, offers: [] });
    } finally {
      await client.query(`update business_customer_memberships set status='active' where id=$1`, [memberA]);
      await client.query(`update businesses set status='active' where id=$1`, [businessB]);
    }
  });

  it('business account reward preview reuses eligibility without leaking foreign accounts or redemption codes', async () => {
    const db = buildDb(client);
    const preview = await businessAccountRewards(db, businessA, accountA);
    expect(preview).toMatchObject({ businessId: businessA, accountId: accountA, canRedeem: true });
    expect(preview.offers).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'At threshold', state: 'ready' }),
      expect.objectContaining({ name: 'Proof applies', state: 'affordable' }),
      expect.objectContaining({ name: 'Not enough', state: 'locked' }),
    ]));
    expect(preview.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'programme', state: 'available' }),
      expect.objectContaining({ source: 'coupon', state: 'issued' }),
    ]));
    expect(JSON.stringify(preview)).not.toContain('Foreign shop');
    expect(JSON.stringify(preview)).not.toContain(couponCode);
    expect(JSON.stringify(preview)).not.toContain(earnedId);
    await expect(businessAccountRewards(db, businessA, accountB)).rejects.toMatchObject({ status: 404 });
    await expect(businessAccountRewards(db, businessB, accountA)).rejects.toMatchObject({ status: 404 });
    expect((await repos.loyaltyAccounts.findById(accountA, businessA))?.points).toBe(40);
  });

  it('business account preview refuses readiness for suspended membership', async () => {
    await client.query(`update business_customer_memberships set status='suspended' where id=$1`, [memberA]);
    try {
      const preview = await businessAccountRewards(buildDb(client), businessA, accountA);
      expect(preview.canRedeem).toBe(false);
      expect(preview.offers.some((r) => r.state === 'ready')).toBe(false);
      expect(preview.records.some((r) => r.canVisit)).toBe(false);
    } finally {
      await client.query(`update business_customer_memberships set status='active' where id=$1`, [memberA]);
    }
  });

  it('refuses earned reward handover for every inactive membership without consuming the reward', async () => {
    const db = buildDb(client);
    for (const status of ['pending', 'left', 'suspended', 'business_exited', 'closed']) {
      await client.query('update business_customer_memberships set status=$1 where id=$2', [status, memberA]);
      try {
        await expect(redeemAccountEntitlement(db, {
          businessId: businessA, accountId: accountA, entitlementId: earnedId, redeemedBy: ownerId, branchId: branchA,
        })).rejects.toMatchObject({
          code: status === 'left' ? 'MEMBERSHIP_REQUIRED' : status === 'suspended' ? 'MEMBERSHIP_SUSPENDED' : 'MEMBERSHIP_UNAVAILABLE',
        });
        expect((await client.query('select status from loyalty_program_entitlements where id=$1', [earnedId])).rows[0]?.status).toBe('available');
        expect((await repos.loyaltyAccounts.findById(accountA, businessA))?.points).toBe(40);
      } finally {
        await client.query("update business_customer_memberships set status='active' where id=$1", [memberA]);
      }
    }
  });

  it('scopes report intake, evidence and review; preserves membership and value', async () => {
    const db = buildDb(client);
    const requestId = randomUUID();
    const body = { requestId, reasonCode: 'fraud_or_scam' as const, reason: 'Synthetic test report', actorId: ownerId, businessId: businessA, accountId: accountA };
    const reviewerId = (await repos.users.create({ email: `${tag}-report-review@example.test`, passwordHash: 'fixture-only', fullName: 'Test reviewer', status: 'active' })).id;
    await expect(submitAccountReport(db, { ...body, accountId: accountB })).rejects.toMatchObject({ status: 404 });
    await expect(submitAccountReport(db, { ...body, purchaseEventId: randomUUID() })).rejects.toMatchObject({ status: 404 });
    await expect(submitAccountReport(db, { ...body, actorId: reviewerId })).rejects.toMatchObject({ status: 403 });
    const report = await submitAccountReport(db, body);
    expect(report.status).toBe('open');
    expect(await submitAccountReport(db, body)).toEqual(report);
    await expect(submitAccountReport(db, { ...body, reason: 'Changed' })).rejects.toMatchObject({ status: 409 });
    expect(await listAccountReports(db, businessA, accountA)).toEqual([expect.objectContaining({ id: report.id, status: 'open' })]);
    await expect(listAccountReports(db, businessB, accountA)).rejects.toMatchObject({ status: 404 });
    await expect(getAccountReportForReview(db, report.id, ownerId)).rejects.toMatchObject({ status: 404 });
    expect(await getAccountReportForReview(db, report.id, reviewerId)).toMatchObject({ id: report.id, reason: body.reason });
    await expect(reviewAccountReport(db, report.id, ownerId, { outcome: 'reviewed', reason: 'Conflict' })).rejects.toMatchObject({ status: 409 });
    expect(await reviewAccountReport(db, report.id, reviewerId, { outcome: 'dismissed', reason: 'Synthetic review' })).toEqual({ id: report.id, status: 'dismissed' });
    await expect(reviewAccountReport(db, report.id, reviewerId, { outcome: 'reviewed', reason: 'Duplicate' })).rejects.toMatchObject({ status: 409 });
    expect(await listAccountReports(db, businessA, accountA)).toEqual([expect.objectContaining({ id: report.id, status: 'dismissed' })]);
    expect((await repos.customerMemberships.findByCustomerAndBusiness(customerId, businessA))?.status).toBe('active');
    expect((await repos.loyaltyAccounts.findById(accountA, businessA))?.points).toBe(40);
    const audit = (await client.query('select action,metadata from audit_log where entity_id=$1 order by created_at', [report.id])).rows;
    expect(audit.map(row => row.action)).toEqual(['loyalty.account_report_submitted', 'loyalty.account_report_viewed', 'loyalty.account_report_reviewed']);
    expect(JSON.stringify(audit)).not.toContain(body.reason);
    await expect(client.query("update loyalty_account_reports set reason='rewrite' where id=$1", [report.id])).rejects.toThrow();
  });

  it('keeps the existing single-use cashier guard with independent connections and shows confirmation afterward', async () => {
    const workers = [new Client({ connectionString: DATABASE_URL }), new Client({ connectionString: DATABASE_URL })];
    await Promise.all(workers.map((w) => w.connect()));
    try {
      const race = await Promise.allSettled(workers.map((w) => redeemAccountEntitlement(buildDb(w), {
        accountId: accountA, businessId: businessA, branchId: branchA, entitlementId: earnedId, redeemedBy: ownerId,
      })));
      expect(race.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect((await current()).businesses[0]?.records).toEqual(expect.arrayContaining([
        expect.objectContaining({ source: 'programme', state: 'redeemed', canVisit: false, redeemedAt: expect.any(String) }),
      ]));
    } finally {
      await Promise.all(workers.map((w) => w.end()));
    }
  });
});
