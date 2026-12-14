import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { platformCommandCentreRoutes } from '../../src/platform/command-centre.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-04: the Command Centre summary is real, aggregate-only, and role-scoped. Counts are compared as deltas on a shared database. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-04-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/command-centre', platformCommandCentreRoutes);
app.onError(errorHandler);

type Summary = { generatedAt: string; businesses: { total: number; active: number }; subscriptions?: object; customers?: { total: number; restricted: number }; attention?: object };
async function summary(token: string) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request('/api/v1/platform/command-centre/summary', { headers: { Authorization: `Bearer ${token}` } }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const json = (await res.json().catch(() => ({}))) as { data?: Summary };
  return { status: res.status, cache: res.headers.get('cache-control'), data: json.data as Summary };
}

describe.skipIf(!databaseUrl)('PCC-04 command centre summary (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const tokens: Record<string, string> = {};
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    for (const role of ['admin', 'support', 'billing'] as const) {
      const u = await repos.users.create({ email: `pcc4-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      tokens[role] = await signAccessToken(u.id, SECRET);
    }
    const plain = await repos.users.create({ email: `pcc4-plain-${run}@example.test`, fullName: 'plain', passwordHash: 'x', status: 'active' });
    tokens.plain = await signAccessToken(plain.id, SECRET);
  });
  afterAll(async () => { await client?.end(); });

  it('scopes the fields to the role and refuses an account with no platform role', async () => {
    const admin = await summary(tokens.admin!); const support = await summary(tokens.support!); const billing = await summary(tokens.billing!);
    expect([admin.status, support.status, billing.status]).toEqual([200, 200, 200]);
    expect(admin.cache).toBe('no-store');
    expect(admin.data.attention).toBeDefined(); expect(admin.data.customers).toBeDefined();
    expect(support.data.customers).toBeDefined(); expect(support.data.attention).toBeUndefined();
    expect(billing.data.customers).toBeUndefined(); expect(billing.data.attention).toBeUndefined(); expect(billing.data.subscriptions).toBeDefined();
    expect((await summary(tokens.plain!)).status).toBe(403);
    expect((await summary('')).status).toBe(401);
  });

  it('reports real counts: they move exactly with the underlying records', async () => {
    const before = (await summary(tokens.admin!)).data;
    const repos = createRepositories(buildDb(client));
    const c1 = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}`, fullName: 'Count One' } as never);
    const c2 = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}`, fullName: 'Count Two' } as never);
    await client.query(`update customers set status='suspended', suspended_until = now() + interval '3 days' where id=$1`, [c2.id]);
    const owner = (await repos.users.create({ email: `pcc4-owner-${run}@example.test`, fullName: 'o', passwordHash: 'x', status: 'active' })).id;
    await repos.businesses.create({ name: `PCC4 ${run}`, slug: `pcc4-${run}` });
    const after = (await summary(tokens.admin!)).data;
    expect(after.customers!.total - before.customers!.total).toBe(2);
    expect(after.customers!.restricted - before.customers!.restricted).toBe(1);
    expect(after.businesses.total - before.businesses.total).toBe(1);
    expect(after.businesses.active - before.businesses.active).toBe(1);
    expect(owner).toBeTruthy();
  });

  it('contains only numbers and a timestamp: no names, contacts or per-person rows', async () => {
    const body = JSON.stringify((await summary(tokens.admin!)).data);
    expect(body).not.toMatch(/@|\+\d{6,}|fullName|email|phone/i);
  });
});
