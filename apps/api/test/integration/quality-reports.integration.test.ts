import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { signAccessToken, signImpersonationToken } from '../../src/auth/jwt';
import { createCustomerQualityReportRoutes, staffQualityReportRoutes } from '../../src/quality/quality-report.routes';
import type { CustomerAuthVariables } from '../../src/middleware/customer-authenticate';
import { QUALITY_DAILY_REPORT_CAP } from '@echo-grid-feedback/shared-types';

/** QUALITY-01 batch 1 against real PostgreSQL through the real routes. Synthetic data only; loopback database only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'quality-reports-secret';
const fakeCustomerAuth = createMiddleware<{ Bindings: Bindings; Variables: CustomerAuthVariables }>(async (c, next) => {
  const id = c.req.header('x-test-customer');
  if (!id) return c.body(null, 401);
  c.set('customerId', id);
  await next();
});
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/customer-quality-reports', createCustomerQualityReportRoutes(fakeCustomerAuth as never));
app.route('/api/v1/staff-quality-reports', staffQualityReportRoutes);
app.onError(errorHandler);

const ctx = { route: '/loyalty/dashboard/discover', locale: 'en', deviceCategory: 'phone' };
const good = (over: Record<string, unknown> = {}) => ({ category: 'SPELLING_ERROR', description: 'The word "recieve" is misspelt on this page.', context: ctx, ...over });
type Call = { customer?: string; token?: string; body?: unknown; on?: boolean; path: string };
async function call(o: Call) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (o.customer) headers.set('x-test-customer', o.customer);
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    ...(o.on === false ? {} : { QUALITY_REPORTS_ENABLED: 'true' }),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1${o.path}`, { method: 'POST', headers, body: JSON.stringify(o.body) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: { id: string; status: string; duplicate: boolean }; error?: { code?: string } };
  return { status: res.status, json, text };
}

describe.skipIf(!databaseUrl)('QUALITY-01 batch 1: submissions (real PostgreSQL)', () => {
  let client: Client; let c1: string; let c2: string; let staffToken: string; let staffId: string; let platformToken: string; let platformId: string;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const run = randomUUID().slice(0, 8);

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mkCustomer = async (n: string) => (await q(`insert into customers (phone, full_name) values ($1,$2) returning id`, [`+2547${run.replace(/\D/g, '1').padEnd(4, '1').slice(0, 4)}${Math.floor(Math.random() * 1e5).toString().padStart(5, '0')}`, n]))[0].id as string;
    c1 = await mkCustomer('Quality One'); c2 = await mkCustomer('Quality Two');
    const mkUser = async (k: string, role?: string) => {
      const u = await repos.users.create({ email: `q01-${k}-${run}@example.test`, fullName: k, passwordHash: 'x', status: 'active' });
      if (role) await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      return u.id;
    };
    staffId = await mkUser('staff'); platformId = await mkUser('plat', 'support');
    staffToken = await signAccessToken(staffId, SECRET);
    platformToken = await signAccessToken(platformId, SECRET);
  });
  afterAll(async () => {
    await client.query('delete from quality_reports where reporter_customer_id = any($1) or reporter_user_id = any($2)', [[c1, c2], [staffId, platformId]]);
    await client.query('delete from customers where id = any($1)', [[c1, c2]]);
    await client.end();
  });

  it('is a generic 404 while the control is off, before authentication', async () => {
    const r = await call({ path: '/customer-quality-reports', body: good(), on: false });
    expect(r.status).toBe(404);
    expect((await call({ path: '/staff-quality-reports', body: good(), on: false })).status).toBe(404);
  });

  it('requires authentication', async () => {
    expect((await call({ path: '/customer-quality-reports', body: good() })).status).toBe(401);
    expect((await call({ path: '/staff-quality-reports', body: good() })).status).toBe(401);
  });

  it('stores a customer report as SUBMITTED with the server-derived reporter, role and retention', async () => {
    const r = await call({ path: '/customer-quality-reports', customer: c1, body: good() });
    expect(r.status).toBe(201);
    expect(r.json.data).toMatchObject({ status: 'SUBMITTED', duplicate: false });
    const [row] = await q('select * from quality_reports where id=$1', [r.json.data!.id]);
    expect(row).toMatchObject({ reporter_customer_id: c1, reporter_user_id: null, reporter_role: 'customer', status: 'SUBMITTED', route: '/loyalty/dashboard/discover', locale: 'en', device_category: 'phone' });
    expect(new Date(row.expires_at).getTime()).toBeGreaterThan(Date.now() + 700 * 86400_000);
  });

  it('answers an identical open report with the existing one (no second row), per reporter', async () => {
    const body = good({ description: 'Duplicate check text for this reporter.' });
    const first = await call({ path: '/customer-quality-reports', customer: c1, body });
    const again = await call({ path: '/customer-quality-reports', customer: c1, body: { ...body, description: '  DUPLICATE   check text for this reporter. ' } });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.json.data).toMatchObject({ id: first.json.data!.id, duplicate: true });
    const other = await call({ path: '/customer-quality-reports', customer: c2, body });
    expect(other.status).toBe(201);
    expect(other.json.data!.id).not.toBe(first.json.data!.id);
  });

  it('refuses SECURITY_VULNERABILITY on the ordinary route and stores nothing', async () => {
    const before = await q('select count(*)::int n from quality_reports where reporter_customer_id=$1', [c2]);
    const r = await call({ path: '/customer-quality-reports', customer: c2, body: good({ category: 'SECURITY_VULNERABILITY', description: 'Sensitive vulnerability description here.' }) });
    expect(r.status).toBe(422);
    expect(r.json.error?.code).toBe('USE_CONFIDENTIAL_PATH');
    expect((await q('select count(*)::int n from quality_reports where reporter_customer_id=$1', [c2]))[0].n).toBe(before[0].n);
    await expect(client.query(`insert into quality_reports (reporter_customer_id, reporter_role, category, description, route, locale, dedupe_key, expires_at) values ($1,'customer','SECURITY_VULNERABILITY','12345','/x','en',repeat('a',64),now()+interval '1 day')`, [c2])).rejects.toThrow(/quality_reports_category_valid/);
  });

  it('rejects unknown keys, private-looking context, bad routes, locales and descriptions', async () => {
    const bad = async (body: unknown) => (await call({ path: '/customer-quality-reports', customer: c2, body })).status;
    expect(await bad(good({ reporterRole: 'platform_staff' }))).toBe(400);
    expect(await bad(good({ context: { ...ctx, token: 'abc' } }))).toBe(400);
    expect(await bad(good({ context: { ...ctx, email: 'a@b.c' } }))).toBe(400);
    expect(await bad(good({ context: { ...ctx, route: 'https://evil.example/x' } }))).toBe(400);
    expect(await bad(good({ context: { ...ctx, locale: 'xx' } }))).toBe(400);
    expect(await bad(good({ context: { ...ctx, catalogueRevision: 'nope' } }))).toBe(400);
    expect(await bad(good({ description: 'abc' }))).toBe(400);
    expect(await bad(good({ description: 'x'.repeat(2001) }))).toBe(400);
    expect(await bad(good({ category: 'NOT_A_CATEGORY' }))).toBe(400);
  });

  it('normalises the route (no query, hash or identifiers) before storing', async () => {
    const r = await call({ path: '/customer-quality-reports', customer: c2, body: good({ description: 'Route normalisation sample text.', context: { ...ctx, route: `/Loyalty/Dashboard/${randomUUID()}/rewards?token=secret#frag` } }) });
    expect(r.status).toBe(201);
    const [row] = await q('select route from quality_reports where id=$1', [r.json.data!.id]);
    expect(row.route).toBe('/loyalty/dashboard/:id/rewards');
  });

  it('derives staff roles from the session: business staff vs platform staff; impersonation is refused', async () => {
    const a = await call({ path: '/staff-quality-reports', token: staffToken, body: good({ description: 'Staff plane report one here.' }) });
    const b = await call({ path: '/staff-quality-reports', token: platformToken, body: good({ description: 'Platform plane report one here.' }) });
    expect([a.status, b.status], a.text).toEqual([201, 201]);
    expect((await q('select reporter_role, reporter_user_id from quality_reports where id=$1', [a.json.data!.id]))[0]).toMatchObject({ reporter_role: 'business_staff', reporter_user_id: staffId });
    expect((await q('select reporter_role from quality_reports where id=$1', [b.json.data!.id]))[0].reporter_role).toBe('platform_staff');
    const imp = (await signImpersonationToken(staffId, platformId, SECRET)).token;
    // Impersonation is refused by authentication in this harness (401) or by the route (404); either way nothing is stored in the impersonated person's name.
    const refused = await call({ path: '/staff-quality-reports', token: imp, body: good({ description: 'Impersonated attempt text.' }) });
    expect([401, 404]).toContain(refused.status);
    expect((await q(`select count(*)::int n from quality_reports where reporter_user_id=$1 and description='Impersonated attempt text.'`, [staffId]))[0].n).toBe(0);
  });

  it('enforces the daily cap per reporter', async () => {
    const cap = await Promise.resolve(QUALITY_DAILY_REPORT_CAP);
    const who = await q(`insert into customers (phone, full_name) values ($1,'Cap') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]);
    const id = who[0].id as string;
    try {
      for (let i = 0; i < cap; i++) {
        expect((await call({ path: '/customer-quality-reports', customer: id, body: good({ description: `Cap sample report number ${i} text.` }) })).status).toBe(201);
      }
      const over = await call({ path: '/customer-quality-reports', customer: id, body: good({ description: 'One report over the cap here.' }) });
      expect(over.status).toBe(429);
      expect(over.json.error?.code).toBe('REPORT_LIMIT_REACHED');
    } finally {
      await client.query('delete from quality_reports where reporter_customer_id=$1', [id]);
      await client.query('delete from customers where id=$1', [id]);
    }
  });

  it('removes the reports with the customer (account erasure cascade)', async () => {
    const who = await q(`insert into customers (phone, full_name) values ($1,'Erase') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]);
    const id = who[0].id as string;
    await call({ path: '/customer-quality-reports', customer: id, body: good({ description: 'Report that must vanish with the account.' }) });
    await client.query('delete from customers where id=$1', [id]);
    expect((await q('select count(*)::int n from quality_reports where reporter_customer_id=$1', [id]))[0].n).toBe(0);
  });
});
