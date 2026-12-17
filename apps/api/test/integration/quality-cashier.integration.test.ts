import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { signCashierAccessToken } from '../../src/auth/jwt';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { staffQualityReportRoutes, platformQualityReportRoutes } from '../../src/quality/quality-report.routes';

/** QUALITY-01 batch 5 against real PostgreSQL with the real cashier scope guard and authenticate: a cashier token may SUBMIT a report (tagged 'cashier') and nothing else. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'quality-cashier-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', cashierScopeGuard as never);
app.route('/api/v1/staff-quality-reports', staffQualityReportRoutes);
app.route('/api/v1/platform/quality-reports', platformQualityReportRoutes);
app.onError(errorHandler);

const body = { category: 'WRONG_TRANSLATION', description: 'The French label on the account screen is wrong.', context: { route: '/cashier/account', locale: 'fr', deviceCategory: 'phone' } };
async function call(path: string, token: string, method = 'GET', on = true) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, ...(on ? { QUALITY_REPORTS_ENABLED: 'true' } : {}),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method, headers, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as { data?: { id: string }; error?: { code?: string } } };
}

describe.skipIf(!databaseUrl)('QUALITY-01 batch 5: cashier submission (real PostgreSQL)', () => {
  let client: Client; let userId: string; let token: string;
  const run = randomUUID().slice(0, 8);
  const createdReports: string[] = [];

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const user = await repos.users.create({ email: `q05-cashier-${run}@example.test`, fullName: 'Cashier Test', passwordHash: 'x', status: 'active' });
    userId = user.id;
    const session = randomUUID(); // a random UUID v4 satisfies the session-id pattern
    await client.query(`insert into refresh_tokens (user_id, token_hash, session_id, expires_at) values ($1,$2,$3, now() + interval '1 day')`, [userId, `hash-${run}`, session]);
    token = await signCashierAccessToken(userId, SECRET, { sessionId: session, businessId: randomUUID() });
  });
  afterAll(async () => {
    await client.query('delete from quality_reports where reporter_user_id = $1', [userId]);
    await client.query('delete from refresh_tokens where user_id = $1', [userId]);
    await client.query('delete from users where id = any($1)', [[userId]]);
    await client.end();
  });

  it('a cashier token submits a report, recorded as the cashier role', async () => {
    const r = await call('/staff-quality-reports', token, 'POST');
    expect(r.status).toBe(201);
    createdReports.push(r.json.data!.id);
    const row = (await client.query('select reporter_role, reporter_user_id from quality_reports where id=$1', [r.json.data!.id])).rows[0] as { reporter_role: string; reporter_user_id: string };
    expect(row.reporter_role).toBe('cashier');
    expect(row.reporter_user_id).toBe(userId);
  });

  it('a cashier token cannot read history, reopen, or reach the platform workspace', async () => {
    const id = createdReports[0] ?? randomUUID();
    for (const [method, path] of [['GET', '/staff-quality-reports'], ['POST', `/staff-quality-reports/${id}/reopen`], ['GET', '/platform/quality-reports']] as const) {
      const r = await call(path, token, method);
      expect(r.status, `${method} ${path}`).toBe(403);
      expect(r.json.error?.code).toBe('CASHIER_ROUTE_DENIED');
    }
  });

  it('while the control is off a cashier submission gets the generic 404 and writes nothing', async () => {
    const before = (await client.query('select count(*)::int n from quality_reports where reporter_user_id=$1', [userId])).rows[0].n as number;
    const r = await call('/staff-quality-reports', token, 'POST', false);
    expect(r.status).toBe(404);
    const after = (await client.query('select count(*)::int n from quality_reports where reporter_user_id=$1', [userId])).rows[0].n as number;
    expect(after).toBe(before);
  });

  it('a revoked cashier session can no longer submit', async () => {
    await client.query('update refresh_tokens set revoked_at = now() where user_id=$1', [userId]);
    const r = await call('/staff-quality-reports', token, 'POST');
    expect(r.status).toBe(401);
  });
});
