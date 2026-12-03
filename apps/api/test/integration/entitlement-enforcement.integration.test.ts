import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { Hono } from 'hono';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { requireEntitlement } from '../../src/entitlements/entitlement-enforcement';
import type { PlanEntitlements } from '../../src/entitlements/entitlement-gate';
import { AppError } from '../../src/lib/errors';
import { appDbOf } from '../helpers/runtime-db';

describe.skipIf(!process.env.DATABASE_URL)('entitlement enforcement middleware (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let bizPaid: string; let bizNone: string;
  const plans: PlanEntitlements[] = [{ planId: `growth_${run}`, features: ['segments_rfm'], limits: {} }];

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const owner = (await createRepositories(db).users.create({ email: `ent-owner-${run}@example.test`, fullName: 'o', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizPaid = (await bs.createBusiness({ name: `ENT P ${run}` } as never, owner)).businessId;
    bizNone = (await bs.createBusiness({ name: `ENT N ${run}` } as never, owner)).businessId;
    const plan = (await admin.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1,$1,0) RETURNING id', [`growth_${run}`])).rows[0].id as string;
    // Creating a business gives it a default (trialing) subscription; bizNone keeps that, bizPaid is moved onto the approved plan as active.
    await admin.query("UPDATE business_subscriptions SET plan_id = $2, status = 'active' WHERE business_id = $1", [bizPaid, plan]);
  });
  afterAll(async () => { await admin.end(); });

  const appFor = (businessId: string, feature: 'segments_rfm' | 'analytics_advanced') => {
    const app = new Hono<{ Variables: { businessId: string } }>();
    app.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status) : c.json({ code: 'X' }, 500)));
    app.use('*', async (c, next) => { c.set('businessId', businessId); await next(); });
    app.use('*', requireEntitlement(feature, plans) as never);
    app.get('/x', (c) => c.json({ ok: true }));
    return app;
  };
  const call = (app: ReturnType<typeof appFor>, flag?: string) => app.fetch(new Request('https://t/x'), { HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, ENTITLEMENT_ENFORCEMENT_ENABLED: flag } as never, { waitUntil() {} } as never);

  it('flag off: nothing changes, even for a business with no subscription', async () => {
    expect((await call(appFor(bizNone, 'segments_rfm'))).status).toBe(200);
    expect((await call(appFor(bizNone, 'segments_rfm'), 'false')).status).toBe(200);
  });
  it('flag on: an active subscription whose approved plan includes the feature passes', async () => {
    expect((await call(appFor(bizPaid, 'segments_rfm'), 'true')).status).toBe(200);
  });
  it('flag on: a feature not in the plan, and a business that is only trialing, get 403 ENTITLEMENT_REQUIRED', async () => {
    const a = await call(appFor(bizPaid, 'analytics_advanced'), 'true');
    expect(a.status).toBe(403);
    expect(await a.json()).toEqual({ code: 'ENTITLEMENT_REQUIRED' });
    expect((await call(appFor(bizNone, 'segments_rfm'), 'true')).status).toBe(403);
  });
});
