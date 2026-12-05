import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { buildDb } from '../../src/db/client';
import { AppError } from '../../src/lib/errors';
import { createRepositories } from '../../src/repositories';

/**
 * Starter customer capacity (Owner ruling 2026-12-05: 150 unique enrolled customers). Real concurrency: every join runs on its own connection.
 * Fixtures are tiny: the business is pre-filled by SQL to just below the limit, so the boundary is exercised for real without 150 service calls.
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl) {
  const target = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1'].includes(target.hostname) || !['/echogrid_test', '/echogrid_ci_pg18', '/echogrid_core_loyalty_test'].includes(target.pathname)) {
    throw new Error('Customer capacity test requires a disposable loopback PostgreSQL test database.');
  }
}

describe.skipIf(!databaseUrl)('Starter customer capacity (disposable PostgreSQL)', () => {
  const run = randomUUID();
  const clients: Client[] = [];
  let admin: Client;
  let repos: ReturnType<typeof createRepositories>;
  const planIds: Record<string, string> = {};

  const connect = async () => {
    const client = new Client({ connectionString: databaseUrl });
    await client.connect();
    clients.push(client);
    return client;
  };
  const service = async (capacityEnforced: boolean) => new CustomerMembershipService(buildDb(await connect()), { capacityEnforced });
  // Random numbers collide with rows from other test files or earlier runs (it happened once in CI), so a unique-phone violation is retried with a fresh number.
  const newCustomer = async () => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return (await repos.customers.create({ phone: `+1587${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, phoneVerifiedAt: new Date() })).id;
      } catch (e) {
        const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
        if (code !== '23505' || attempt >= 25) throw e;
      }
    }
  };
  const plan = async (key: string) => {
    const r = await admin.query(`INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1, $1, 0) ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key RETURNING id`, [key]);
    return (planIds[key] = r.rows[0].id as string);
  };
  const business = async (planKey: string | null, holders: number) => {
    const id = (await repos.businesses.create({ name: `Cap ${planKey ?? 'none'}`, slug: `cap-${planKey ?? 'none'}-${randomUUID().slice(0, 8)}` })).id;
    if (planKey) await admin.query(`INSERT INTO business_subscriptions (business_id, plan_id, status) VALUES ($1, $2, 'active')`, [id, await plan(planKey)]);
    for (let i = 0; i < holders; i += 1) {
      const c = await newCustomer();
      await admin.query(`INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1, $2, 'active')`, [c, id]);
    }
    return id;
  };
  const join = (svc: CustomerMembershipService, customerId: string, businessId: string) =>
    svc.join({ customerId, businessId, onboardingSource: 'integration_test', onboardingReference: `cap-${run}`, consentVersion: 'v1' });
  const holders = async (businessId: string) => Number((await admin.query(`SELECT count(*) AS n FROM business_customer_memberships WHERE business_id = $1 AND status IN ('pending','active','suspended')`, [businessId])).rows[0].n);
  const code = (e: unknown) => (e instanceof AppError ? e.code : String(e));

  beforeAll(async () => {
    admin = await connect();
    repos = createRepositories(buildDb(admin));
  });
  afterAll(async () => { await Promise.all(clients.map((c) => c.end().catch(() => undefined))); });

  it('admits the 150th customer and refuses the 151st with CUSTOMER_CAPACITY_REACHED', async () => {
    const b = await business('starter', 148);
    await join(await service(true), await newCustomer(), b);
    await join(await service(true), await newCustomer(), b);
    expect(await holders(b)).toBe(150);
    const err = await join(await service(true), await newCustomer(), b).then(() => null, (e: unknown) => e);
    expect(code(err)).toBe('CUSTOMER_CAPACITY_REACHED');
    expect(await holders(b)).toBe(150);
  });

  it('concurrent joins by different customers can never exceed the limit (6 racers, 2 positions left)', async () => {
    const b = await business('starter', 148);
    const customers = await Promise.all(Array.from({ length: 6 }, newCustomer));
    const services = await Promise.all(customers.map(() => service(true)));
    const results = await Promise.allSettled(customers.map((c, i) => join(services[i]!, c, b)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    for (const r of results) if (r.status === 'rejected') expect(code(r.reason)).toBe('CUSTOMER_CAPACITY_REACHED');
    expect(await holders(b)).toBe(150);
  });

  it('an existing member re-joining at full capacity is idempotent and consumes no position', async () => {
    const b = await business('starter', 149);
    const member = await newCustomer();
    await join(await service(true), member, b);
    expect(await holders(b)).toBe(150);
    await join(await service(true), member, b);
    expect(await holders(b)).toBe(150);
  });

  it('a customer who left frees a position, and returning takes one again', async () => {
    const b = await business('starter', 149);
    const member = await newCustomer();
    await join(await service(true), member, b);
    await (await service(true)).leave(member, b);
    expect(await holders(b)).toBe(149);
    const other = await newCustomer();
    await join(await service(true), other, b);
    const err = await join(await service(true), member, b).then(() => null, (e: unknown) => e);
    expect(code(err)).toBe('CUSTOMER_CAPACITY_REACHED');
  });

  it('a business already above its limit keeps every customer and only new enrolment is refused', async () => {
    const b = await business('starter', 160);
    const err = await join(await service(true), await newCustomer(), b).then(() => null, (e: unknown) => e);
    expect(code(err)).toBe('CUSTOMER_CAPACITY_REACHED');
    expect(await holders(b)).toBe(160);
  });

  it('a suspended member at full capacity is answered as not reactivatable, never with a capacity error, and keeps their position', async () => {
    const b = await business('starter', 149);
    const member = await newCustomer();
    await join(await service(true), member, b);
    await admin.query(`UPDATE business_customer_memberships SET status = 'suspended', suspended_at = now() WHERE customer_id = $1 AND business_id = $2`, [member, b]);
    expect(await holders(b)).toBe(150);
    const err = await join(await service(true), member, b).then(() => null, (e: unknown) => e);
    expect(code(err)).toBe('MEMBERSHIP_NOT_REACTIVATABLE');
    expect(await holders(b)).toBe(150);
  });

  it('upgrade and downgrade change the enforced limit immediately: a Growth business is not capped by this check, and returning to Starter caps again', async () => {
    const b = await business('starter', 150);
    const err = await join(await service(true), await newCustomer(), b).then(() => null, (e: unknown) => e);
    expect(code(err)).toBe('CUSTOMER_CAPACITY_REACHED');
    await admin.query(`UPDATE business_subscriptions SET plan_id = $1 WHERE business_id = $2`, [await plan('growth'), b]);
    await join(await service(true), await newCustomer(), b);
    expect(await holders(b)).toBe(151);
    await admin.query(`UPDATE business_subscriptions SET plan_id = $1 WHERE business_id = $2`, [await plan('starter'), b]);
    const again = await join(await service(true), await newCustomer(), b).then(() => null, (e: unknown) => e);
    expect(code(again)).toBe('CUSTOMER_CAPACITY_REACHED');
    expect(await holders(b)).toBe(151);
  });

  it('is not enforced when the control is off, and not applied to plans without an enforced limit', async () => {
    const starter = await business('starter', 150);
    await join(await service(false), await newCustomer(), starter);
    expect(await holders(starter)).toBe(151);
    for (const key of ['growth', 'business', 'enterprise', null]) {
      const b = await business(key, 150);
      await join(await service(true), await newCustomer(), b);
      expect(await holders(b)).toBe(151);
    }
  });
});
