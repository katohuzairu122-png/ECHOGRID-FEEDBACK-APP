import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyAccountService } from '../../src/loyalty/loyalty-account.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { resetMoneyStorageScaleCache } from '../../src/loyalty/money-storage';
import { appDbOf } from '../helpers/runtime-db';

/** CASHIER-CX-02C: the purchase preview is the real purchase path, rolled back. */
describe.skipIf(!process.env.DATABASE_URL)('cashier purchase preview (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let repos: ReturnType<typeof createRepositories>;
  let programmes: LoyaltyProgramService;
  let loyalty: LoyaltyAccountService;
  let ownerId: string;
  let n = 0;

  async function business(currency: string) {
    n += 1;
    const businessId = (await new BusinessService(appDbOf(buildDb(admin))).createBusiness({ name: `CX ${n} ${run}` } as never, ownerId)).businessId;
    await admin.query(`update businesses set default_currency=$2 where id=$1`, [businessId, currency]);
    const branchId = (await repos.branches.create({ businessId, name: 'Main', slug: `cx-${n}-${run}` })).id;
    return { businessId, branchId };
  }
  async function member(businessId: string) {
    const customer = await repos.customers.create({ phone: `+1555${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}` });
    const membership = await repos.customerMemberships.create({ customerId: customer.id, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'cx' });
    return (await repos.loyaltyAccounts.create({ customerId: customer.id, businessId, membershipId: membership.id })).id;
  }
  async function activate(businessId: string, type: string, config: Record<string, unknown>) {
    const draft = await programmes.createDraft(businessId, ownerId, { type, config });
    await programmes.validate(businessId, ownerId, draft.id);
    await programmes.activate(businessId, ownerId, draft.id);
  }
  const counts = async (accountId: string) => ({
    tx: Number((await admin.query(`select count(*) from loyalty_transactions where loyalty_account_id=$1`, [accountId])).rows[0].count),
    ev: Number((await admin.query(`select count(*) from loyalty_purchase_events where loyalty_account_id=$1`, [accountId])).rows[0].count),
    points: Number((await admin.query(`select points from loyalty_accounts where id=$1`, [accountId])).rows[0].points),
  });

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    programmes = new LoyaltyProgramService(appDbOf(db));
    loyalty = new LoyaltyAccountService(appDbOf(db));
    ownerId = (await repos.users.create({ email: `cx-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    resetMoneyStorageScaleCache();
  });
  afterAll(async () => { await admin.end(); });

  it('previews exactly what the real purchase then does, and writes nothing', async () => {
    const b = await business('KWD');
    const account = await member(b.businessId);
    await activate(b.businessId, 'LP-03', { pointsPerCurrencyUnit: '10' });
    const input = { businessId: b.businessId, branchId: b.branchId, accountId: account, purchaseAmount: '12.345', channel: 'branch' as const, staffUserId: ownerId };
    const before = await counts(account);
    const preview = await loyalty.previewPurchase(input);
    expect(await counts(account)).toEqual(before);
    expect(preview).toMatchObject({ pointsBefore: 0, pointsAfter: 123, pointsEarned: 123 });
    const real = await loyalty.recordPurchase({ ...input, idempotencyKey: `cx-${run}-1` });
    expect(real.account.points).toBe(preview.pointsAfter);
    // Previewing again after the purchase starts from the new balance and still writes nothing.
    const after = await counts(account);
    expect((await loyalty.previewPurchase(input)).pointsBefore).toBe(123);
    expect(await counts(account)).toEqual(after);
  });

  it('refuses amounts the business currency cannot hold, without writing', async () => {
    const usd = await business('USD');
    const account = await member(usd.businessId);
    await activate(usd.businessId, 'LP-03', { pointsPerCurrencyUnit: '1' });
    const base = { businessId: usd.businessId, branchId: usd.branchId, accountId: account, channel: 'branch' as const, staffUserId: ownerId };
    await expect(loyalty.previewPurchase({ ...base, purchaseAmount: '12.345' })).rejects.toMatchObject({ code: 'INVALID_PURCHASE_AMOUNT' });
    await expect(loyalty.previewPurchase({ ...base, purchaseAmount: -5 })).rejects.toBeDefined();
    expect((await loyalty.previewPurchase({ ...base, purchaseAmount: '12.34' })).pointsEarned).toBe(12);
    expect((await counts(account)).tx).toBe(0);
  });

  it('never previews another business\'s account', async () => {
    const a = await business('USD');
    const other = await business('USD');
    const foreign = await member(other.businessId);
    await expect(loyalty.previewPurchase({ businessId: a.businessId, branchId: a.branchId, accountId: foreign, purchaseAmount: 10, channel: 'branch', staffUserId: ownerId })).rejects.toBeDefined();
  });
});
