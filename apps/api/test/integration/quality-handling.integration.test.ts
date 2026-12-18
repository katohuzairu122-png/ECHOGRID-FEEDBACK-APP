import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { signAccessToken } from '../../src/auth/jwt';
import { createCustomerQualityReportRoutes, platformQualityReportRoutes, staffQualityReportRoutes } from '../../src/quality/quality-report.routes';
// @ts-expect-error plain ESM script without declarations
import { countExpired, purgeExpired } from '../../scripts/quality-retention-purge.mjs';
import type { CustomerAuthVariables } from '../../src/middleware/customer-authenticate';

/** MASTER-05 handling (assignment, priority, escalation, retention class, legal hold) through the real routes and the retention purge, against real PostgreSQL. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'quality-handling-secret';
const fakeCustomerAuth = createMiddleware<{ Bindings: Bindings; Variables: CustomerAuthVariables }>(async (c, next) => {
  const id = c.req.header('x-test-customer');
  if (!id) return c.body(null, 401);
  c.set('customerId', id);
  await next();
});
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/customer-quality-reports', createCustomerQualityReportRoutes(fakeCustomerAuth as never));
app.route('/api/v1/staff-quality-reports', staffQualityReportRoutes);
app.route('/api/v1/platform/quality-reports', platformQualityReportRoutes);
app.onError(errorHandler);

type Json = { data?: any; error?: { code?: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(path: string, o: { method?: string; customer?: string; token?: string; body?: unknown; on?: boolean } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (o.customer) headers.set('x-test-customer', o.customer);
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    ...(o.on === false ? {} : { QUALITY_REPORTS_ENABLED: 'true' }),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const method = o.method ?? 'GET';
  const res = await app.request(`/api/v1${path}`, { method, headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, text, code: json.error?.code };
}
const body = (over: Record<string, unknown> = {}) => ({ category: 'WRONG_TRANSLATION', description: 'The French label on this page is wrong.', context: { route: '/dashboard', locale: 'fr', deviceCategory: 'desktop' }, ...over });

describe.skipIf(!databaseUrl)('MASTER-05: report handling and retention safeguards (real PostgreSQL)', () => {
  let client: Client; let c1: string; let sup: string; let adm: string; let bill: string; let supId: string; let admId: string; let billId: string;
  const run = randomUUID().slice(0, 8);
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mkReport = async (description: string) => (await call('/customer-quality-reports', { method: 'POST', customer: c1, body: body({ description }) })).json.data.id as string;
  const handle = (id: string, token: string, b: Record<string, unknown>) => call(`/platform/quality-reports/${id}/handling`, { method: 'POST', token, body: b });
  const created: string[] = [];

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    c1 = (await q(`insert into customers (phone, full_name) values ($1,'Handling One') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]))[0].id as string;
    const mkUser = async (k: string, role: string) => {
      const u = await repos.users.create({ email: `q05-${k}-${run}@example.test`, fullName: k, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$2 where id=$1', [u.id, role]); created.push(u.id); return u.id;
    };
    supId = await mkUser('sup', 'support'); admId = await mkUser('adm', 'admin'); billId = await mkUser('bill', 'billing');
    sup = await signAccessToken(supId, SECRET); adm = await signAccessToken(admId, SECRET); bill = await signAccessToken(billId, SECRET);
  });
  afterAll(async () => {
    await client.query('delete from quality_reports where reporter_customer_id = $1', [c1]);
    await client.query('delete from customers where id = $1', [c1]);
    await client.end();
  });

  it('authority: 404 when off, 401 anonymous, 403 billing; validation refuses empty and reasonless escalation', async () => {
    const id = await mkReport('Handling authority synthetic report.');
    expect((await handle(id, sup, { priority: 'HIGH' })).status).toBe(200);
    expect((await call(`/platform/quality-reports/${id}/handling`, { method: 'POST', token: sup, on: false, body: { priority: 'LOW' } })).status).toBe(404);
    expect((await call(`/platform/quality-reports/${id}/handling`, { method: 'POST', body: { priority: 'LOW' } })).status).toBe(401);
    expect((await handle(id, bill, { priority: 'LOW' })).status).toBe(403);
    expect((await handle(id, sup, {})).status).toBe(400);
    expect((await handle(id, sup, { escalate: true })).status).toBe(400);
    expect((await handle(id, sup, { legalHold: true })).status).toBe(400);
    expect((await handle(id, sup, { priority: 'HIGH', extra: 1 })).status).toBe(400);
  });

  it('assigns only to active support/admin, audits changes without text or reporter, and orders the queue by escalation then priority', async () => {
    const a = await mkReport('Handling assignment synthetic report A.');
    const b = await mkReport('Handling assignment synthetic report B.');
    expect((await handle(a, sup, { assigneeUserId: billId })).code).toBe('ASSIGNEE_INVALID');
    expect((await handle(a, sup, { assigneeUserId: admId, priority: 'URGENT' })).json.data.changed.sort()).toEqual(['assignee', 'priority']);
    expect((await handle(a, sup, { priority: 'URGENT' })).json.data.changed).toEqual([]);
    expect((await handle(b, adm, { escalate: true, reason: 'Synthetic escalation reason.' })).status).toBe(200);
    const queue = (await call('/platform/quality-reports?limit=50', { token: sup })).json.data.items as Array<{ id: string; escalated: boolean; priority: string; assigneeUserId: string | null }>;
    const ia = queue.findIndex((x) => x.id === a); const ib = queue.findIndex((x) => x.id === b);
    expect(ib).toBeLessThan(ia);
    expect(queue[ia]).toMatchObject({ priority: 'URGENT', assigneeUserId: admId, escalated: false });
    const detail = (await call(`/platform/quality-reports/${a}`, { token: sup })).json.data;
    expect(detail.handling).toMatchObject({ priority: 'URGENT', assigneeUserId: admId, retentionClass: 'STANDARD', legalHold: false });
    expect(detail.handling.history.length).toBe(1);
    const audit = await q(`select metadata::text as m from audit_log where entity_id = $1 and action = 'quality.report_handled'`, [a]);
    expect(audit[0].m).not.toContain('Handling assignment synthetic');
    expect(audit[0].m).not.toContain(c1);
  });

  it('escalation and evidence classification are one-way', async () => {
    const id = await mkReport('Handling irreversibility synthetic report.');
    expect((await handle(id, sup, { escalate: true, reason: 'Synthetic escalation reason.' })).status).toBe(200);
    expect((await handle(id, sup, { escalate: false })).status).toBe(409);
    expect((await handle(id, sup, { retentionClass: 'EVIDENCE', reason: 'Synthetic evidence reason.' })).status).toBe(200);
    expect((await handle(id, sup, { retentionClass: 'STANDARD' })).code).toBe('EVIDENCE_IRREVERSIBLE');
  });

  it('retention purge (synthetic) skips legal hold, EVIDENCE and unexpired EXTENDED; purges the unmarked and a released hold', async () => {
    const mkExpired = async (tag: string) => {
      const r = await q(
        `insert into quality_reports (reporter_customer_id, reporter_role, category, description, route, locale, device_category, dedupe_key, status, created_at, expires_at)
         values ($1,'customer','WRONG_TRANSLATION',$2,'/x','fr','desktop',$3,'CLOSED', now() - interval '800 days', now() - interval '1 day') returning id`,
        [c1, `purge ${tag} ${run}`, randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '')]);
      return r[0].id as string;
    };
    const plain = await mkExpired('plain'); const held = await mkExpired('held'); const evid = await mkExpired('evid'); const ext = await mkExpired('ext'); const released = await mkExpired('released');
    expect((await handle(held, sup, { legalHold: true, reason: 'Synthetic legal hold reason.' })).status).toBe(200);
    expect((await handle(evid, sup, { retentionClass: 'EVIDENCE', reason: 'Synthetic evidence reason.' })).status).toBe(200);
    expect((await handle(ext, sup, { retentionClass: 'EXTENDED' })).status).toBe(200);
    expect((await handle(released, sup, { legalHold: true, reason: 'Synthetic legal hold reason.' })).status).toBe(200);
    expect((await handle(released, sup, { legalHold: false, reason: 'Synthetic release reason.' })).status).toBe(200);
    const exists = async (id: string) => (await q('select 1 from quality_reports where id=$1', [id])).length === 1;
    const before = await countExpired(client, new Date());
    expect(before).toBeGreaterThanOrEqual(2);
    await purgeExpired(client, new Date(), 500);
    expect(await exists(plain)).toBe(false);
    expect(await exists(released)).toBe(false);
    expect(await exists(held)).toBe(true);
    expect(await exists(evid)).toBe(true);
    expect(await exists(ext)).toBe(true);
    expect((await q('select 1 from quality_report_handling where report_id=$1', [plain])).length).toBe(0);
  });
});
