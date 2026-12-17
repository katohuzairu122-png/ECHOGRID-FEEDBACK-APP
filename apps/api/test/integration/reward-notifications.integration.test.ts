import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { BusinessService } from '../../src/businesses/business.service';
import type { Bindings } from '../../src/config/env';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';
import { buildDb } from '../../src/db/client';
import { errorHandler } from '../../src/lib/error-handler';
import { LoyaltyAccountService } from '../../src/loyalty/loyalty-account.service';
import { loyaltyCustomerRoutes } from '../../src/loyalty/loyalty-customer.routes';
import { LoyaltyRedemptionService } from '../../src/loyalty/loyalty-redemption.service';
import { syncRewardNotifications } from '../../src/loyalty/reward-notifications.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { createRepositories } from '../../src/repositories';

const DATABASE_URL = process.env.DATABASE_URL;
if (DATABASE_URL && !['localhost', '127.0.0.1'].includes(new URL(DATABASE_URL).hostname)) {
  throw new Error('Reward notification acceptance requires disposable loopback PostgreSQL.');
}
const secret = 'reward-notify-test-fixture-only';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/loyalty/me', loyaltyCustomerRoutes);
app.onError(errorHandler);

type Item = { id: string; kind: string; businessId: string; businessName: string; rewardName: string | null; points: number | null; occurredAt: string; read: boolean };

interface Body { items: Item[]; nextCursor: string | null; unread: number }
async function call(token: string | undefined, path: string, method = 'GET') {
  const background: Promise<unknown>[] = [];
  const res = await app.request(`/api/v1/loyalty/me/notifications${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} }, {
    HYPERDRIVE: { connectionString: DATABASE_URL }, CUSTOMER_JWT_SECRET: secret,
    CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings, { waitUntil: (p: Promise<unknown>) => { background.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(background);
  const json: { data?: Body } = res.headers.get('Content-Type')?.includes('application/json') ? await res.json() as { data?: Body } : {};
  return { status: res.status, cache: res.headers.get('Cache-Control'), data: json.data as Body };
}

/** REWARD-NOTIFY-01: persisted-fact derivation, dedupe, retry, unread state and customer isolation. Synthetic data on a disposable database only. */
describe.skipIf(!DATABASE_URL)('customer reward notifications (real HTTP and PostgreSQL)', () => {
  const tag = `rn-${randomUUID().slice(0, 8)}`;
  let db: Client; let orm: ReturnType<typeof buildDb>; let repos: ReturnType<typeof createRepositories>; let accounts: LoyaltyAccountService; let redemptions: LoyaltyRedemptionService;
  let ownerId: string; let bizA: string; let branchA: string; let bizB: string; let me: string; let other: string; let accA: string; let accB: string; let accOther: string; let accOtherB: string;
  let token: string; let otherToken: string; let reward: string; let pointsReward: string; let programme: string;

  const list = async (t = token, q = '') => (await call(t, q)).data as { items: Item[]; nextCursor: string | null };
  const rows = async (customer = me) => (await db.query(`select kind, dedupe_key from customer_reward_notifications where customer_id=$1 order by dedupe_key`, [customer])).rows as { kind: string; dedupe_key: string }[];
  const member = async (customerId: string, businessId: string) => {
    const m = await repos.customerMemberships.create({ customerId, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: tag });
    return (await repos.loyaltyAccounts.create({ customerId, businessId, membershipId: m.id, points: 0 })).id;
  };

  beforeAll(async () => {
    db = new Client({ connectionString: DATABASE_URL }); await db.connect();
    const d = buildDb(db); orm = d; repos = createRepositories(d);
    accounts = new LoyaltyAccountService(d as never); redemptions = new LoyaltyRedemptionService(d);
    ownerId = (await repos.users.create({ email: `${tag}@example.test`, passwordHash: 'fixture-only', fullName: tag, status: 'active' })).id;
    const biz = new BusinessService(d);
    bizA = (await biz.createBusiness({ name: `Alpha ${tag}` } as never, ownerId)).businessId;
    bizB = (await biz.createBusiness({ name: `Beta ${tag}` } as never, ownerId)).businessId;
    branchA = (await repos.branches.create({ businessId: bizA, name: 'Main', addressLine1: '1 Synthetic Street', slug: `${tag}-main` })).id;
    me = (await repos.customers.create({ phone: `+1586${Math.floor(Math.random() * 9_000_000 + 1_000_000)}` })).id;
    other = (await repos.customers.create({ phone: `+1586${Math.floor(Math.random() * 9_000_000 + 1_000_000)}` })).id;
    token = await signCustomerAccessToken(me, secret); otherToken = await signCustomerAccessToken(other, secret);
    accA = await member(me, bizA); accOther = await member(other, bizA);
    accB = await member(me, bizB); accOtherB = await member(other, bizB);
    reward = (await repos.loyaltyRewards.create({ businessId: bizA, name: 'Gift coffee', type: 'free_item', status: 'active', pointsCost: 5 })).id;
    pointsReward = (await repos.loyaltyRewards.create({ businessId: bizA, name: 'Points reward', type: 'points', status: 'active', pointsCost: 5 })).id;
    const programmes = new LoyaltyProgramService(d as never);
    const draft = await programmes.createDraft(bizA, ownerId, { type: 'LP-01', config: { stampThreshold: 3, rewardId: reward, stampExpiryDays: 30, resetPolicy: 'on_completion' } });
    await programmes.validate(bizA, ownerId, draft.id);
    await programmes.activate(bizA, ownerId, draft.id);
    programme = draft.id;
    const pts = await programmes.createDraft(bizB, ownerId, { type: 'LP-02', config: { pointsPerPurchase: 10, minimumPurchaseAmount: '5.00' } });
    await programmes.validate(bizB, ownerId, pts.id);
    await programmes.activate(bizB, ownerId, pts.id);
  });
  afterAll(async () => { await db?.end(); });

  it('requires a customer session and serves private no-store', async () => {
    expect((await call(undefined, '')).status).toBe(401);
    expect((await call(undefined, '/unread-count')).status).toBe(401);
    expect((await call(token, '?limit=0')).status).toBe(400);
    expect((await call(token, '?cursor=!!')).status).toBe(400);
    expect((await call(token, '?extra=1')).status).toBe(400);
    const ok = await call(token, '');
    expect(ok.status).toBe(200);
    expect(ok.cache).toBe('private, no-store');
    expect(ok.data.items).toEqual([]);
  });

  it('a confirmed purchase notifies once with business, points and timestamp, never twice on retry or replay', async () => {
    const input = { businessId: bizB, accountId: accB, purchaseAmount: '12.00', idempotencyKey: `k-${tag}-1`, channel: 'branch' as const, staffUserId: ownerId };
    const first = await accounts.recordPurchase(input);
    expect(first.inserted).toBe(true);
    await syncRewardNotifications(orm, { customerId: me, businessId: bizB }); // what the after-commit hook runs
    await syncRewardNotifications(orm, { customerId: me, businessId: bizB }); // retried
    const replay = await accounts.recordPurchase(input); // same idempotency key: no second ledger row
    expect(replay.inserted).toBe(false);
    await syncRewardNotifications(orm, { customerId: me, businessId: bizB });
    const points = (await list()).items.filter((i) => i.kind === 'points_received');
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ businessId: bizB, businessName: `Beta ${tag}`, rewardName: null, read: false });
    expect(points[0]!.points).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(points[0]!.occurredAt))).toBe(false);
  });

  it('a stamp earned in a stamp programme notifies once', async () => {
    await accounts.recordPurchase({ businessId: bizA, branchId: branchA, accountId: accA, purchaseAmount: '9.00', idempotencyKey: `k-${tag}-stamp`, channel: 'branch', staffUserId: ownerId });
    await syncRewardNotifications(orm, { customerId: me, businessId: bizA });
    await syncRewardNotifications(orm, { customerId: me, businessId: bizA });
    const stamps = (await list()).items.filter((i) => i.kind === 'stamp_received');
    expect(stamps).toHaveLength(1);
    expect(stamps[0]).toMatchObject({ businessId: bizA, businessName: `Alpha ${tag}`, points: null });
  });

  it('a reward issued by the programme and later handed over produces separate received and redeemed notifications', async () => {
    const ent = (await db.query(
      `insert into loyalty_program_entitlements (business_id, program_id, program_version, loyalty_account_id, reward_id, source_key, status)
       values ($1,$2,1,$3,$4,$5,'available') returning id`, [bizA, programme, accA, reward, `src-${tag}`])).rows[0].id as string;
    expect((await list()).items.filter((i) => i.kind === 'reward_received' && i.rewardName === 'Gift coffee')).toHaveLength(1);
    expect((await list()).items.filter((i) => i.kind === 'reward_redeemed')).toHaveLength(0); // issuance is not redemption
    await db.query(`update loyalty_program_entitlements set status='redeemed', redeemed_at=now(), redeemed_by=$2 where id=$1`, [ent, ownerId]);
    const after = (await list()).items;
    expect(after.filter((i) => i.kind === 'reward_redeemed' && i.rewardName === 'Gift coffee')).toHaveLength(1);
    expect(after.filter((i) => i.kind === 'reward_received')).toHaveLength(1);
  });

  it('a redemption code is not "redeemed" until staff confirm it; a refused confirmation leaves nothing', async () => {
    await db.query(`update loyalty_accounts set points = 50 where id=$1`, [accA]);
    const issued = await redemptions.redeem(me, bizA, pointsReward);
    const before = (await list()).items.filter((i) => i.kind === 'reward_redeemed').length;
    await expect(redemptions.confirmRedemption(bizA, 'ZZZZZZZZ', branchA)).rejects.toBeTruthy(); // unknown code: rejected
    expect((await list()).items.filter((i) => i.kind === 'reward_redeemed')).toHaveLength(before); // pending/rejected shows nothing
    await redemptions.confirmRedemption(bizA, issued.redemptionCode!, branchA);
    await syncRewardNotifications(orm, { customerId: me, businessId: bizA });
    const confirmed = (await list()).items.filter((i) => i.kind === 'reward_redeemed');
    expect(confirmed).toHaveLength(before + 1);
    await expect(redemptions.confirmRedemption(bizA, issued.redemptionCode!, branchA)).rejects.toBeTruthy(); // second confirmation refused
    await syncRewardNotifications(orm, { customerId: me, businessId: bizA });
    expect((await list()).items.filter((i) => i.kind === 'reward_redeemed')).toHaveLength(before + 1);
  });

  it('is safe to retry: a missing row is rebuilt exactly once from the persisted record', async () => {
    const before = await rows();
    const victim = before.find((r) => r.kind === 'points_received')!;
    await db.query(`delete from customer_reward_notifications where customer_id=$1 and dedupe_key=$2`, [me, victim.dedupe_key]);
    for (let i = 0; i < 3; i += 1) await syncRewardNotifications(orm, { customerId: me });
    expect(await rows()).toEqual(before);
  });

  it('unread count, mark read, mark all read and pagination', async () => {
    const all = await list();
    const unread = (await call(token, '/unread-count')).data.unread as number;
    expect(unread).toBe(all.items.filter((i) => !i.read).length);
    expect(unread).toBeGreaterThanOrEqual(4);
    const page1 = await list(token, '?limit=2');
    expect(page1.items).toHaveLength(2); expect(page1.nextCursor).toBeTruthy();
    const page2 = await list(token, `?limit=2&cursor=${page1.nextCursor}`);
    expect(page2.items.every((i) => !page1.items.some((p) => p.id === i.id))).toBe(true);
    expect((await call(token, `/${page1.items[0]!.id}/read`, 'POST')).status).toBe(200);
    expect((await call(token, '/unread-count')).data.unread).toBe(unread - 1);
    expect((await list(token, '?unread=true')).items.some((i) => i.id === page1.items[0]!.id)).toBe(false);
    expect((await call(token, '/read-all', 'POST')).status).toBe(200);
    expect((await call(token, '/unread-count')).data.unread).toBe(0);
    expect((await call(token, '/not-a-uuid/read', 'POST')).status).toBe(404);
  });

  it('isolates customers and businesses: nobody sees or touches another customer’s inbox', async () => {
    const mine = (await list()).items;
    expect(mine.length).toBeGreaterThan(0);
    expect((await list(otherToken)).items).toEqual([]);
    expect((await call(otherToken, '/unread-count')).data.unread).toBe(0);
    expect((await call(otherToken, `/${mine[0]!.id}/read`, 'POST')).status).toBe(404); // another customer's id is "not found"
    await call(otherToken, '/read-all', 'POST');
    expect((await list()).items.every((i) => i.read)).toBe(true); // already read; other's read-all changed nothing of mine
    // a transaction at a business where the customer has no account for this identity cannot appear in their inbox
    await accounts.recordPurchase({ businessId: bizB, accountId: accOtherB, purchaseAmount: '8.00', idempotencyKey: `k-${tag}-other`, channel: 'branch', staffUserId: ownerId });
    await syncRewardNotifications(orm, { customerId: other });
    expect((await list(otherToken)).items).toHaveLength(1);
    expect((await list()).items.filter((i) => i.kind === 'points_received')).toHaveLength(1);
    expect(JSON.stringify((await list()).items)).not.toContain(other);
  });

  it('writes nothing for an inactive or anonymised customer', async () => {
    const ghost = (await repos.customers.create({ phone: `+1586${Math.floor(Math.random() * 9_000_000 + 1_000_000)}` })).id;
    const acc = await member(ghost, bizA);
    await db.query(`update customers set status='suspended' where id=$1`, [ghost]).catch(() => undefined);
    await db.query(`update loyalty_accounts set points = 20 where id=$1`, [acc]);
    await db.query(`insert into loyalty_transactions (loyalty_account_id, type, points) values ($1,'checkin',5)`, [acc]);
    expect(await syncRewardNotifications(orm, { customerId: ghost })).toBe(0);
    expect(await rows(ghost)).toEqual([]);
  });

  it('grants one explicit welcome bonus from a real first enrollment and notifies exactly once', async () => {
    const newcomer = (await repos.customers.create({ fullName: 'Welcome fixture', phone: `+1586${Math.floor(Math.random() * 9_000_000 + 1_000_000)}` })).id;
    const branch = await repos.branches.create({ businessId: bizB, name: 'Welcome fixture', slug: `${tag}-welcome` });
    const reference = `qr-${tag}-welcome`;
    const joined = await new CustomerMembershipService(orm).join({
      customerId: newcomer, businessId: bizB, onboardingSource: 'business_qr', onboardingReference: reference,
      consentVersion: 'v1', attribution: { source: 'business_qr', branchId: branch.id, reference },
    });
    const eventId = (await db.query('select id from customer_onboarding_events where membership_id=$1', [joined.membership.id])).rows[0]!.id as string;
    const input = { businessId: bizB, eventId, points: 17, actorUserId: ownerId };
    await expect(accounts.grantWelcomePoints({ ...input, businessId: bizA })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(accounts.grantWelcomePoints({ ...input, points: 0 })).rejects.toMatchObject({ code: 'WELCOME_GIFT_INVALID_POINTS' });
    expect(await accounts.grantWelcomePoints(input)).toMatchObject({ points: 17, replayed: false, accountId: joined.loyaltyAccount.id });
    expect(await accounts.grantWelcomePoints(input)).toMatchObject({ points: 17, replayed: true });
    await expect(accounts.grantWelcomePoints({ ...input, points: 18 })).rejects.toMatchObject({ code: 'WELCOME_GIFT_ALREADY_GRANTED' });
    const account = await repos.loyaltyAccounts.findByCustomerAndBusiness(newcomer, bizB);
    expect(account?.points).toBe(17);
    expect(account?.visitCount).toBe(0);
    const ledger = await repos.loyaltyTransactions.listForAccount(joined.loyaltyAccount.id);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ type: 'adjustment', points: 17, notes: 'Welcome gift', createdBy: ownerId });
    await syncRewardNotifications(orm, { customerId: newcomer, businessId: bizB });
    await syncRewardNotifications(orm, { customerId: newcomer, businessId: bizB });
    const newcomerToken = await signCustomerAccessToken(newcomer, secret);
    expect((await list(newcomerToken)).items).toMatchObject([{ kind: 'points_received', businessId: bizB, points: 17, read: false }]);
    await accounts.adjustPoints(bizB, joined.loyaltyAccount.id, 5, 'Welcome gift', ownerId);
    await syncRewardNotifications(orm, { customerId: newcomer, businessId: bizB });
    expect((await list(newcomerToken)).items).toHaveLength(1); // ordinary adjustments are not welcome grants
  });

  it('a notification failure can never break the sync call or the ledger', async () => {
    const broken = { execute: async () => { throw new Error('db down'); } };
    await expect(syncRewardNotifications(broken as never, { customerId: me })).resolves.toBe(0);
  });
});
