import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import type { Bindings } from '../../src/config/env';
import { errorHandler } from '../../src/lib/error-handler';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { publicQualityReportRoutes } from '../../src/quality/quality-report.routes';
import { QUALITY_ANONYMOUS_HOURLY_CAP, QUALITY_ANONYMOUS_DESCRIPTION_MAX } from '@echo-grid-feedback/shared-types';

/** QUALITY-01 batch 6 against real PostgreSQL through the real route: anonymous reports store no identity, are capped, deduplicated and gated. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', cashierScopeGuard as never);
app.route('/api/v1/public-quality-reports', publicQualityReportRoutes);
app.onError(errorHandler);

const TAG = `anon-test-${Math.random().toString(36).slice(2, 8)}`;
const payload = (over: Record<string, unknown> = {}) => ({ category: 'WRONG_TRANSLATION', description: `The label is wrong ${TAG}`, context: { route: '/legal/terms', locale: 'fr', deviceCategory: 'phone' }, ...over });
async function call(body: unknown, o: { on?: boolean; headers?: Record<string, string>; limiter?: boolean } = {}) {
  const pending: Promise<unknown>[] = [];
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, ...(o.on === false ? {} : { QUALITY_REPORTS_ENABLED: 'true' }),
    AUTH_RATE_LIMITER: { limit: async () => ({ success: o.limiter !== false }) }, API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request('/api/v1/public-quality-reports', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(o.headers ?? {}) }, body: JSON.stringify(body) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as { data?: { duplicate: boolean } & Record<string, unknown>; error?: { code?: string } } };
}

describe.skipIf(!databaseUrl)('QUALITY-01 batch 6: anonymous reports (real PostgreSQL)', () => {
  let client: Client;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mine = () => q(`select * from quality_reports where reporter_role='anonymous' and description like $1`, [`%${TAG}%`]);
  beforeAll(async () => { client = new Client({ connectionString: databaseUrl }); await client.connect(); });
  afterAll(async () => { await client.query(`delete from quality_reports where reporter_role='anonymous' and description like $1`, [`%${TAG}%`]); await client.end(); });

  it('stores a report with no identity of any kind, and returns no id or other report', async () => {
    const r = await call(payload());
    expect(r.status).toBe(201);
    expect(r.json.data).toEqual({ duplicate: false });
    const rows = await mine();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reporter_role: 'anonymous', reporter_customer_id: null, reporter_user_id: null, status: 'SUBMITTED' });
    for (const col of Object.keys(rows[0])) expect(col, col).not.toMatch(/(^|_)(ip|address|cookie|email|phone|contact)(_|$)/);
  });

  it('an identical open report is answered as a duplicate, not stored again', async () => {
    const r = await call(payload());
    expect(r.status).toBe(200);
    expect(r.json.data).toEqual({ duplicate: true });
    expect(await mine()).toHaveLength(1);
  });

  it('rejects the confidential category, an over-long text, extra identity fields and a forged role', async () => {
    expect((await call(payload({ category: 'SECURITY_VULNERABILITY', description: `x vulnerability ${TAG}` }))).status).toBeGreaterThanOrEqual(400);
    expect((await call(payload({ description: 'x'.repeat(QUALITY_ANONYMOUS_DESCRIPTION_MAX + 5) }))).status).toBe(400);
    for (const extra of [{ email: 'a@b.test' }, { reporterRole: 'platform_staff' }, { customerId: '00000000-0000-4000-8000-000000000001' }]) {
      expect((await call({ ...payload({ description: `Extra field ${TAG}` }), ...extra })).status, JSON.stringify(extra)).toBe(400);
    }
    expect(await mine()).toHaveLength(1);
  });

  it('is a generic 404 while the control is off and writes nothing', async () => {
    const before = (await mine()).length;
    const r = await call(payload({ description: `Control off ${TAG}` }), { on: false });
    expect(r.status).toBe(404);
    expect((await mine()).length).toBe(before);
  });

  it('is refused when the per-source rate limit says so', async () => {
    const r = await call(payload({ description: `Rate limited ${TAG}` }), { limiter: false });
    expect(r.status).toBe(429);
    expect((await mine()).some((x) => String(x.description).includes('Rate limited'))).toBe(false);
  });

  it('a cashier-scoped token is refused on this route', async () => {
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'x', client: 'cashier', bid: 'x' })).toString('base64url')}.sig`;
    const r = await call(payload({ description: `Cashier token ${TAG}` }), { headers: { Authorization: `Bearer ${token}` } });
    expect(r.status).toBe(403);
    expect(r.json.error?.code).toBe('CASHIER_ROUTE_DENIED');
  });

  it('stops at the global hourly circuit breaker', async () => {
    const existing = (await q(`select count(*)::int n from quality_reports where reporter_role='anonymous' and created_at > now() - interval '1 hour'`))[0].n as number;
    const fill = Math.max(0, QUALITY_ANONYMOUS_HOURLY_CAP - existing);
    await client.query(
      `insert into quality_reports (reporter_role, category, description, route, locale, device_category, dedupe_key, expires_at)
       select 'anonymous','OTHER', 'filler ${TAG} ' || g, '/x','en','unknown', md5(g::text || $2) || md5($2 || g::text), now() + interval '30 days' from generate_series(1,$1) g`,
      [fill, TAG]);
    const r = await call(payload({ description: `Over the cap ${TAG}` }));
    expect(r.status).toBe(429);
    expect(r.json.error?.code).toBe('REPORT_LIMIT_REACHED');
  });
});
