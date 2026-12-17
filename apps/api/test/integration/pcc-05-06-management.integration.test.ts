import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { platformCustomerRoutes } from '../../src/platform/customer-directory.routes';
import { platformBusinessRoutes } from '../../src/platform/business-directory.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-05/06: management facts for a customer and a business over the real routes: aggregate facts only, role-scoped, audited. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-05-06-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/customers', platformCustomerRoutes);
app.route('/api/v1/platform/businesses', platformBusinessRoutes);
app.onError(errorHandler);

async function call(path: string, token: string) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1/platform${path}`, { headers: { Authorization: `Bearer ${token}` } }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, text, json: (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> } };
}

describe.skipIf(!databaseUrl)('PCC-05/06 management facts (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  let admin = ''; let billing = ''; let customerId = ''; let businessId = '';
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mk = async (role: string) => { const u = await repos.users.create({ email: `pcc56-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' }); await client.query('update users set platform_role=$2 where id=$1', [u.id, role]); return signAccessToken(u.id, SECRET); };
    admin = await mk('admin'); billing = await mk('billing');
    const c = await repos.customers.create({ phone: `+1559${Math.floor(Math.random() * 1e9)}`, fullName: 'Secret Name', email: `secret-${run}@example.test` } as never);
    customerId = c.id;
    await client.query(`update customers set phone_verified_at = now(), preferred_locale = 'fr' where id = $1`, [customerId]);
    businessId = (await repos.businesses.create({ name: `PCC56 ${run}`, slug: `pcc56-${run}` })).id;
    await repos.branches.create({ businessId, name: 'Main', slug: `m-${run}` });
    await repos.customerMemberships.create({ customerId, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'pcc56' });
  });
  afterAll(async () => { await client?.end(); });

  it('customer detail carries management facts and still hides name, email and full phone', async () => {
    const r = await call(`/customers/${customerId}`, admin);
    expect(r.status).toBe(200);
    expect(r.json.data!.management).toEqual({ phoneVerified: true, preferredLocale: 'fr', reportsOpen: 0, reportsTotal: 0 });
    expect(r.text).not.toMatch(/Secret Name|secret-|@example\.test/);
    expect(String(r.json.data!.maskedPhone)).toContain('*');
    expect((await client.query(`select count(*)::int n from audit_log where action='platform.customer_viewed' and entity_id=$1`, [customerId])).rows[0].n).toBe(1);
  });

  it('registration attention is admin-only, time-bounded and contact-free', async () => {
    const owner = (await client.query('select id from users where email=$1', [`pcc56-admin-${run}@example.test`])).rows[0]!.id;
    const recent = randomUUID();
    const old = randomUUID();
    const deleted = randomUUID();
    await client.query(`insert into businesses (id, name, slug, created_by, created_at, is_deleted)
      values ($1, $4, $5, $7, now() - interval '1 minute', false),
             ($2, $4, $6, $7, now() - interval '25 hours', false),
             ($3, $4, $8, $7, now() - interval '1 minute', true)`,
      [recent, old, deleted, `NOTIFY ${run}`, `notify-new-${run}`, `notify-old-${run}`, owner, `notify-deleted-${run}`]);
    const r = await call('/businesses/registrations/recent', admin);
    expect(r.status).toBe(200);
    const data = r.json.data!;
    const list = data.businesses as { id: string; name: string; createdAt: string }[];
    const [count] = (await client.query(`select count(*)::int as n from businesses
      where is_deleted=false and created_by is not null and created_at >= $1 and created_at <= $2`, [data.since, data.until])).rows;
    expect(data.total).toBe(count.n);
    expect(list.length).toBe(Math.min(20, Number(data.total)));
    expect(list.some((row) => row.id === old || row.id === deleted)).toBe(false);
    if (Number(data.total) <= 20) expect(list.some((row) => row.id === recent)).toBe(true);
    for (const row of list) expect(Object.keys(row).sort()).toEqual(['createdAt', 'id', 'name']);
    expect((await call('/businesses/registrations/recent', billing)).status).toBe(403);
    expect((await call('/businesses/registrations/recent', 'bad')).status).toBe(401);
  });

  it('business overview reports counts and states for every platform role, and rejects a malformed id', async () => {
    for (const token of [admin, billing]) {
      const r = await call(`/businesses/${businessId}/overview`, token);
      expect(r.status).toBe(200);
      expect(r.json.data).toEqual({ branches: 1, members: 1, verification: 'unverified', subscription: null, livePosts: 0 });
    }
    expect((await call('/businesses/not-a-uuid/overview', admin)).status).toBe(404);
    expect((await call(`/businesses/${randomUUID()}/overview`, admin)).status).toBe(404);
    expect((await call(`/businesses/${businessId}/overview`, 'bad')).status).toBe(401);
  });
});
