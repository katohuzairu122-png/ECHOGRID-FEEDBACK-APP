import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { Hono } from 'hono';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { assertCounterpartyEntitled, hasFullDirectoryAccess, requireCommercialCaller, requireCommercialPartnership } from '../../src/b2b/b2b-commercial-entitlement';
import { APPROVED_PLAN_ENTITLEMENTS } from '../../src/communications/approved-plans';
import { AppError } from '../../src/lib/errors';
import { appDbOf } from '../helpers/runtime-db';

/** ENT-B2B-01: the real approved plan matrix is used (Growth/Business entitled, Starter/Free not). */
describe.skipIf(!process.env.DATABASE_URL)('B2B commercial entitlement (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  const biz: Record<'growth' | 'business' | 'starter' | 'free' | 'expired', string> = { growth: '', business: '', starter: '', free: '', expired: '' };
  let pGrowthBusiness: string; let pGrowthStarter: string; let owner: string;

  async function setPlan(businessId: string, key: string, status: string, trialEndsAt: string | null = null) {
    const plan = (await admin.query('SELECT id FROM subscription_plans WHERE key = $1', [key])).rows[0]?.id as string
      ?? (await admin.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1,$1,0) RETURNING id', [key])).rows[0].id as string;
    await admin.query('UPDATE business_subscriptions SET plan_id = $2, status = $3, trial_ends_at = $4 WHERE business_id = $1', [businessId, plan, status, trialEndsAt]);
  }
  async function partnership(x: string, y: string) {
    const [a, b] = x < y ? [x, y] : [y, x]; // the schema stores the pair ordered (a < b)
    const req = (await admin.query("INSERT INTO b2b_partnership_requests (requester_business_id, target_business_id, created_by_user_id, status, reason, idempotency_key, expires_at, responded_at, responded_by_user_id) VALUES ($1,$2,$3,'accepted','r',$4, now() + interval '1 day', now(), $3) RETURNING id", [a, b, owner, `k-${run}-${a}-${b}`])).rows[0].id;
    return (await admin.query('INSERT INTO b2b_partnerships (source_request_id, business_a_id, business_b_id) VALUES ($1,$2,$3) RETURNING id', [req, a, b])).rows[0].id as string;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    owner = (await createRepositories(db).users.create({ email: `b2bc-${run}@example.test`, fullName: 'o', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    for (const k of Object.keys(biz) as (keyof typeof biz)[]) biz[k] = (await bs.createBusiness({ name: `B2BC ${k} ${run}` } as never, owner)).businessId;
    await setPlan(biz.growth, 'growth', 'active');
    await setPlan(biz.business, 'business', 'active');
    await setPlan(biz.starter, 'starter', 'active');
    await setPlan(biz.free, 'free', 'active');
    await setPlan(biz.expired, 'growth', 'trialing', new Date(Date.now() - 86_400_000).toISOString());
    pGrowthBusiness = await partnership(biz.growth, biz.business);
    pGrowthStarter = await partnership(biz.growth, biz.starter);
  });
  afterAll(async () => { await admin.end(); });

  const env = (flag?: string) => ({ HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, ENTITLEMENT_ENFORCEMENT_ENABLED: flag }) as never;
  const ctx = { waitUntil() {} } as never;
  const appFor = (businessId: string, kind: 'caller' | 'partnership') => {
    const app = new Hono<{ Variables: { businessId: string } }>();
    app.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status) : c.json({ code: 'X' }, 500)));
    app.use('*', async (c, next) => { c.set('businessId', businessId); await next(); });
    app.post('/p/:id', (kind === 'caller' ? requireCommercialCaller() : requireCommercialPartnership()) as never, (c) => c.json({ ok: true }));
    app.post('/x', requireCommercialCaller() as never, (c) => c.json({ ok: true }));
    return app;
  };
  const post = async (app: ReturnType<typeof appFor>, path: string, flag?: string) => {
    const r = await app.fetch(new Request(`https://t${path}`, { method: 'POST' }), env(flag), ctx);
    return { status: r.status, body: await r.json() };
  };

  it('keeps the commercial boundary when general rollout enforcement is off', async () => {
    for (const k of ['growth', 'business'] as const) expect((await post(appFor(biz[k], 'caller'), '/x')).status).toBe(200);
    for (const k of ['starter', 'free', 'expired'] as const) expect((await post(appFor(biz[k], 'caller'), '/x')).status).toBe(403);
  });
  it('flag on: Growth and Business pass; Starter, Free and an expired trial get ENTITLEMENT_REQUIRED', async () => {
    for (const k of ['growth', 'business'] as const) expect((await post(appFor(biz[k], 'caller'), '/x', 'true')).status).toBe(200);
    for (const k of ['starter', 'free', 'expired'] as const) expect(await post(appFor(biz[k], 'caller'), '/x', 'true')).toEqual({ status: 403, body: { code: 'ENTITLEMENT_REQUIRED' } });
  });
  it('partnership writes need BOTH parties: Growth with Business passes; Growth with Starter is refused with a generic counterparty answer', async () => {
    expect((await post(appFor(biz.growth, 'partnership'), `/p/${pGrowthBusiness}`, 'true')).status).toBe(200);
    expect((await post(appFor(biz.business, 'partnership'), `/p/${pGrowthBusiness}`, 'true')).status).toBe(200);
    expect(await post(appFor(biz.growth, 'partnership'), `/p/${pGrowthStarter}`, 'true')).toEqual({ status: 409, body: { code: 'B2B_COUNTERPARTY_NOT_ENTITLED' } });
  });
  it('the downgraded party is told only that its plan lacks the feature (never the counterparty plan)', async () => {
    expect(await post(appFor(biz.starter, 'partnership'), `/p/${pGrowthStarter}`, 'true')).toEqual({ status: 403, body: { code: 'ENTITLEMENT_REQUIRED' } });
  });
  it('counterparty assertion for a new request mirrors the same rule even while general enforcement is off', async () => {
    const db = buildDb(admin) as never;
    await expect(assertCounterpartyEntitled({ ENTITLEMENT_ENFORCEMENT_ENABLED: 'true' } as never, db, biz.starter)).rejects.toMatchObject({ code: 'B2B_COUNTERPARTY_NOT_ENTITLED' });
    await expect(assertCounterpartyEntitled({ ENTITLEMENT_ENFORCEMENT_ENABLED: 'true' } as never, db, biz.business)).resolves.toBeUndefined();
    await expect(assertCounterpartyEntitled({} as never, db, biz.starter)).rejects.toMatchObject({ code: 'B2B_COUNTERPARTY_NOT_ENTITLED' });
  });
  it('unknown or foreign partnership id falls through to the service (no entitlement leak about other businesses)', async () => {
    expect((await post(appFor(biz.growth, 'partnership'), `/p/${crypto.randomUUID()}`, 'true')).status).toBe(200);
    expect((await post(appFor(biz.business, 'partnership'), `/p/${pGrowthStarter}`, 'true')).status).toBe(200);
  });
  it('matrix sanity: only growth and business carry b2b_commercial', () => {
    const has = (k: string) => APPROVED_PLAN_ENTITLEMENTS.find((p) => p.planId === k)?.features.includes('b2b_commercial');
    expect([has('starter'), has('growth'), has('business')]).toEqual([false, true, true]);
  });

  it('B2B-EXT-05A: full directory detail only for entitled callers; everyone else gets the free preview; the generic rollout flag does not open detail', async () => {
    const db = buildDb(admin) as never;
    const on = { ENTITLEMENT_ENFORCEMENT_ENABLED: 'true' } as never;
    expect(await hasFullDirectoryAccess(on, db, biz.growth)).toBe(true);
    expect(await hasFullDirectoryAccess(on, db, biz.business)).toBe(true);
    for (const k of ['starter', 'free', 'expired'] as const) expect(await hasFullDirectoryAccess(on, db, biz[k]), k).toBe(false);
    expect(await hasFullDirectoryAccess({} as never, db, biz.starter)).toBe(false);
  });
});
