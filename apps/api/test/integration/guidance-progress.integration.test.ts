import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { Client } from 'pg';
import type { Bindings } from '../../src/config/env';
import { errorHandler } from '../../src/lib/error-handler';
import { createCustomerGuidanceProgressRoutes, createStaffGuidanceProgressRoutes } from '../../src/guidance/guidance-progress.routes';

/**
 * UGS-02 guidance progress against a disposable PostgreSQL database. Identity is injected the way the verified middleware would set it
 * (the real authenticate, tenant and customer middleware have their own suites); these cases prove the storage contract: own row only,
 * optimistic revisions, no overwrite by a stale device, read-only impersonation, and cascade removal with the owner.
 */
const url = process.env.DATABASE_URL;
const state = (overrides: Record<string, unknown> = {}) => ({
  version: 2, activation: { paused: false, lastStep: 0 }, tutorials: {}, suggestions: true, offered: [], ...overrides,
});

describe.skipIf(!url)('UGS-02 guidance progress (disposable PostgreSQL)', () => {
  let client: Client;
  const ids = { user: crypto.randomUUID(), other: crypto.randomUUID(), business: crypto.randomUUID(), business2: crypto.randomUUID(), customer: '', customer2: '' };
  let identity: { userId: string; businessId: string; impersonatedBy?: string; customerId: string };

  const staffAuth = createMiddleware(async (c, next) => {
    c.set('userId', identity.userId);
    if (identity.impersonatedBy) c.set('impersonatedBy', identity.impersonatedBy);
    await next();
  });
  const tenant = createMiddleware(async (c, next) => { c.set('businessId', identity.businessId); await next(); });
  const customerAuth = createMiddleware(async (c, next) => { c.set('customerId', identity.customerId); await next(); });
  const app = new Hono<{ Bindings: Bindings }>();
  app.route('/staff', createStaffGuidanceProgressRoutes(staffAuth as never, tenant as never));
  app.route('/customer', createCustomerGuidanceProgressRoutes(customerAuth as never));
  app.onError(errorHandler);

  async function call(path: string, method = 'GET', body?: unknown) {
    const pending: Promise<unknown>[] = [];
    const env = { HYPERDRIVE: { connectionString: url }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, env,
      { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext);
    const json = await res.json() as { data?: { saved?: boolean; state: unknown; revision: number | null }; error?: { code: string } };
    await Promise.allSettled(pending);
    return { status: res.status, ...json };
  }

  beforeAll(async () => {
    client = new Client({ connectionString: url });
    await client.connect();
    for (const id of [ids.user, ids.other]) {
      await client.query(`INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'x', 'Synthetic guidance user')`, [id, `ugs02-${id}@example.test`]);
    }
    for (const id of [ids.business, ids.business2]) {
      await client.query(`INSERT INTO businesses (id, name, slug) VALUES ($1, 'Synthetic guidance business', $2)`, [id, `ugs02-${id}`]);
    }
    ids.customer = (await client.query<{ id: string }>('INSERT INTO customers DEFAULT VALUES RETURNING id')).rows[0]!.id;
    ids.customer2 = (await client.query<{ id: string }>('INSERT INTO customers DEFAULT VALUES RETURNING id')).rows[0]!.id;
    identity = { userId: ids.user, businessId: ids.business, customerId: ids.customer };
  });

  afterAll(async () => {
    await client.query('DELETE FROM customers WHERE id = ANY($1)', [[ids.customer, ids.customer2]]);
    await client.query('DELETE FROM businesses WHERE id = ANY($1)', [[ids.business, ids.business2]]);
    await client.query('DELETE FROM users WHERE id = ANY($1)', [[ids.user, ids.other]]);
    await client.end();
  });

  it('starts empty, saves the first copy and refuses a second first write', async () => {
    expect((await call('/staff')).data).toEqual({ state: null, revision: null });
    const first = await call('/staff', 'PUT', { state: state({ suggestions: false }), baseRevision: null });
    expect(first.data).toMatchObject({ saved: true, revision: 1 });
    const again = await call('/staff', 'PUT', { state: state(), baseRevision: null });
    expect(again.data).toMatchObject({ saved: false, revision: 1, state: { suggestions: false } });
  });

  it('applies a write based on the current revision and refuses a stale device with the newer copy', async () => {
    const tutorials = { rewards: { status: 'completed', step: 4, revision: '2.1' } };
    const next = await call('/staff', 'PUT', { state: state({ suggestions: false, tutorials }), baseRevision: 1 });
    expect(next.data).toMatchObject({ saved: true, revision: 2 });
    const stale = await call('/staff', 'PUT', { state: state(), baseRevision: 1 });
    expect(stale.data).toMatchObject({ saved: false, revision: 2, state: { tutorials } });
    expect((await call('/staff')).data).toMatchObject({ revision: 2, state: { tutorials } });
  });

  it('keeps progress separate per business and per person', async () => {
    identity = { ...identity, businessId: ids.business2 };
    expect((await call('/staff')).data).toEqual({ state: null, revision: null });
    identity = { ...identity, businessId: ids.business, userId: ids.other };
    expect((await call('/staff')).data).toEqual({ state: null, revision: null });
    identity = { ...identity, userId: ids.user };
  });

  it('lets an impersonated session read but never write', async () => {
    identity = { ...identity, impersonatedBy: ids.other };
    expect((await call('/staff')).data).toMatchObject({ revision: 2 });
    const write = await call('/staff', 'PUT', { state: state(), baseRevision: 2 });
    expect(write.status).toBe(403);
    expect(write.error?.code).toBe('IMPERSONATION_READ_ONLY');
    const { impersonatedBy: _stopped, ...ownSession } = identity;
    identity = ownSession;
    expect((await call('/staff')).data).toMatchObject({ revision: 2 });
  });

  it('rejects malformed and oversized state and ignores fields that are not part of the contract', async () => {
    expect((await call('/staff', 'PUT', { state: state({ active: { id: 'rewards', step: 1 } }), baseRevision: 2 })).status).toBe(400);
    expect((await call('/staff', 'PUT', { state: state({ tutorials: { 'bad id': { status: 'completed', step: 0, revision: '2.1' } } }), baseRevision: 2 })).status).toBe(400);
    expect((await call('/staff', 'PUT', { state: state({ offered: Array.from({ length: 101 }, (_, i) => 't' + i) }), baseRevision: 2 })).status).toBe(400);
    expect((await call('/staff', 'PUT', { state: state(), baseRevision: 2, userId: ids.other })).status).toBe(400);
    expect((await call('/staff')).data).toMatchObject({ revision: 2 });
  });

  it('stores customer progress per customer only', async () => {
    const saved = await call('/customer', 'PUT', { state: state({ activation: { paused: true, lastStep: 1 } }), baseRevision: null });
    expect(saved.data).toMatchObject({ saved: true, revision: 1 });
    identity = { ...identity, customerId: ids.customer2 };
    expect((await call('/customer')).data).toEqual({ state: null, revision: null });
    identity = { ...identity, customerId: ids.customer };
    expect((await call('/customer')).data).toMatchObject({ revision: 1, state: { activation: { paused: true } } });
  });

  it('enforces the size and revision constraints in the database and removes rows with their owner', async () => {
    await expect(client.query(`INSERT INTO customer_guidance_progress (customer_id, state) VALUES ($1, $2)`, [ids.customer2, JSON.stringify({ x: 'y'.repeat(17000) })])).rejects.toMatchObject({ code: '23514' });
    await expect(client.query(`INSERT INTO customer_guidance_progress (customer_id, state, revision) VALUES ($1, '{}', 0)`, [ids.customer2])).rejects.toMatchObject({ code: '23514' });
    await client.query('DELETE FROM customers WHERE id = $1', [ids.customer]);
    expect((await client.query('SELECT 1 FROM customer_guidance_progress WHERE customer_id = $1', [ids.customer])).rowCount).toBe(0);
    await client.query('DELETE FROM businesses WHERE id = $1', [ids.business]);
    expect((await client.query('SELECT 1 FROM staff_guidance_progress WHERE business_id = $1', [ids.business])).rowCount).toBe(0);
  });
});
