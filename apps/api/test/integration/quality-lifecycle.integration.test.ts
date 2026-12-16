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
import type { CustomerAuthVariables } from '../../src/middleware/customer-authenticate';

/** QUALITY-01 batch 2 against real PostgreSQL through the real routes: workspace authority, lifecycle, history, reporter view, immutability. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'quality-lifecycle-secret';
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

describe.skipIf(!databaseUrl)('QUALITY-01 batch 2: lifecycle (real PostgreSQL)', () => {
  let client: Client; let c1: string; let c2: string;
  let sup: string; let adm: string; let bill: string; let none: string; let supId: string; let admId: string;
  const run = randomUUID().slice(0, 8);
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mkReport = async (who: string, description: string) => (await call('/customer-quality-reports', { method: 'POST', customer: who, body: body({ description }) })).json.data.id as string;
  const move = (id: string, token: string, b: Record<string, unknown>) => call(`/platform/quality-reports/${id}/transition`, { method: 'POST', token, body: b });
  const created: string[] = [];

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mkCustomer = async (n: string) => (await q(`insert into customers (phone, full_name) values ($1,$2) returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`, n]))[0].id as string;
    c1 = await mkCustomer('Lifecycle One'); c2 = await mkCustomer('Lifecycle Two');
    const mkUser = async (k: string, role?: string) => {
      const u = await repos.users.create({ email: `q02-${k}-${run}@example.test`, fullName: k, passwordHash: 'x', status: 'active' });
      if (role) await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      created.push(u.id); return u.id;
    };
    supId = await mkUser('sup', 'support'); admId = await mkUser('adm', 'admin'); const billId = await mkUser('bill', 'billing'); const noneId = await mkUser('none');
    sup = await signAccessToken(supId, SECRET); adm = await signAccessToken(admId, SECRET); bill = await signAccessToken(billId, SECRET); none = await signAccessToken(noneId, SECRET);
  });
  afterAll(async () => {
    await client.query('delete from quality_reports where reporter_customer_id = any($1)', [[c1, c2]]);
    await client.query('delete from customers where id = any($1)', [[c1, c2]]);
    await client.end();
  });

  it('workspace: generic 404 when off, 401 anonymous, 403 for billing and role-less, allowed for support and admin', async () => {
    expect((await call('/platform/quality-reports', { token: sup, on: false })).status).toBe(404);
    expect((await call('/platform/quality-reports')).status).toBe(401);
    expect((await call('/platform/quality-reports', { token: bill })).status).toBe(403);
    expect((await call('/platform/quality-reports', { token: none })).status).toBe(403);
    expect((await call('/platform/quality-reports', { token: sup })).status).toBe(200);
    expect((await call('/platform/quality-reports/summary', { token: adm })).status).toBe(200);
    const id = await mkReport(c1, 'Workspace authority check report.');
    expect((await move(id, bill, { to: 'TRIAGED' })).status).toBe(403);
    expect((await move(id, none, { to: 'TRIAGED' })).status).toBe(403);
  });

  it('never identifies the reporter in the queue or the detail (role only) and cuts the queue text to an excerpt', async () => {
    const long = `Privacy check ${'x'.repeat(400)}`;
    const id = await mkReport(c1, long);
    const list = await call('/platform/quality-reports?limit=50', { token: sup });
    const row = list.json.data.items.find((i: { id: string }) => i.id === id);
    expect(row.excerpt.length).toBeLessThanOrEqual(240);
    expect(row.reporterRole).toBe('customer');
    const detail = await call(`/platform/quality-reports/${id}`, { token: sup });
    expect(detail.json.data.description).toBe(long);
    for (const t of [list.text, detail.text]) { expect(t).not.toContain(c1); expect(t).not.toMatch(/reporter_customer_id|reporterCustomerId|reporterUserId/); }
  });

  it('walks the lifecycle with append-only history and an audit row that carries no report text', async () => {
    const id = await mkReport(c1, 'Lifecycle walk text that must not reach the audit log.');
    expect((await move(id, sup, { to: 'RESOLVED' })).status).toBe(409);
    for (const to of ['TRIAGED', 'IN_PROGRESS']) expect((await move(id, sup, { to, note: 'internal working note' })).status).toBe(200);
    const done = await move(id, sup, { to: 'RESOLVED', publicMessage: 'We corrected the label.', note: 'fixed in catalogue' });
    expect(done.status).toBe(200);
    const events = await q('select from_status,to_status,actor_kind,actor_user_id,note from quality_report_events where report_id=$1 order by created_at,id', [id]);
    expect(events.map((e) => `${e.from_status}>${e.to_status}`)).toEqual(['SUBMITTED>TRIAGED', 'TRIAGED>IN_PROGRESS', 'IN_PROGRESS>RESOLVED']);
    expect(events.every((e) => e.actor_kind === 'staff' && e.actor_user_id === supId)).toBe(true);
    const audit = await q(`select metadata::text m from audit_log where action='quality.report_transitioned' and entity_id=$1`, [id]);
    expect(audit).toHaveLength(3);
    for (const a of audit) expect(a.m).not.toContain('Lifecycle walk text');
  });

  it('requires a reason to reject and a valid original to mark a duplicate (no chains, not itself)', async () => {
    const a = await mkReport(c1, 'Original report for duplicate checks.'); const b = await mkReport(c2, 'Second report for duplicate checks.'); const c = await mkReport(c1, 'Third report for duplicate checks.');
    expect((await move(a, sup, { to: 'REJECTED' })).status).toBe(400);
    expect((await move(a, sup, { to: 'REJECTED', note: 'Not a defect' })).status).toBe(200);
    expect((await move(b, sup, { to: 'DUPLICATE' })).status).toBe(400);
    expect((await move(b, sup, { to: 'DUPLICATE', duplicateOfId: b })).status).toBe(404);
    expect((await move(b, sup, { to: 'DUPLICATE', duplicateOfId: randomUUID() })).status).toBe(404);
    expect((await move(b, sup, { to: 'DUPLICATE', duplicateOfId: c })).status).toBe(200);
    expect((await q('select duplicate_of_id from quality_reports where id=$1', [b]))[0].duplicate_of_id).toBe(c);
    expect((await move(c, sup, { to: 'DUPLICATE', duplicateOfId: b })).code).toBe('DUPLICATE_CHAIN');
  });

  it('verification needs a different person than the resolver', async () => {
    const id = await mkReport(c2, 'Verification separation sample report.');
    for (const to of ['TRIAGED', 'UNDER_REVIEW', 'RESOLVED']) await move(id, sup, { to });
    expect((await move(id, sup, { to: 'VERIFIED' })).code).toBe('VERIFIER_MUST_DIFFER');
    expect((await move(id, adm, { to: 'VERIFIED' })).status).toBe(200);
    expect((await move(id, adm, { to: 'CLOSED', publicMessage: 'Closed after verification.' })).status).toBe(200);
  });

  it('shows the reporter only status, dates and the public message; never the internal note; other people cannot see or reopen it', async () => {
    const id = await mkReport(c1, 'Reporter view sample report text.');
    await move(id, sup, { to: 'TRIAGED', note: 'SECRET internal triage remark' });
    await move(id, sup, { to: 'IN_PROGRESS' });
    await move(id, sup, { to: 'RESOLVED', publicMessage: 'Thanks, this is fixed.', note: 'SECRET internal fix remark' });
    const mine = await call('/customer-quality-reports', { customer: c1 });
    expect(mine.status).toBe(200);
    expect(mine.text).not.toContain('SECRET');
    const row = mine.json.data.find((r: { id: string }) => r.id === id);
    expect(row).toMatchObject({ status: 'RESOLVED', publicMessage: 'Thanks, this is fixed.', canReopen: true });
    expect(Object.keys(row).sort()).toEqual(['canReopen', 'category', 'createdAt', 'id', 'publicMessage', 'status', 'updatedAt']);
    expect((await call('/customer-quality-reports', { customer: c2 })).json.data.some((r: { id: string }) => r.id === id)).toBe(false);
    expect((await call(`/customer-quality-reports/${id}/reopen`, { method: 'POST', customer: c2, body: { note: 'Not mine to reopen' } })).status).toBe(404);
  });

  it('lets the reporter reopen RESOLVED or CLOSED within the window, once, with history; the window ends', async () => {
    const id = await mkReport(c1, 'Reopen window sample report text.');
    expect((await call(`/customer-quality-reports/${id}/reopen`, { method: 'POST', customer: c1, body: { note: 'Too early to reopen' } })).code).toBe('ILLEGAL_TRANSITION');
    for (const to of ['TRIAGED', 'IN_PROGRESS', 'RESOLVED']) await move(id, sup, { to });
    expect((await call(`/customer-quality-reports/${id}/reopen`, { method: 'POST', customer: c1, body: { note: 'x' } })).status).toBe(400);
    const r = await call(`/customer-quality-reports/${id}/reopen`, { method: 'POST', customer: c1, body: { note: 'It is still wrong on my phone.' } });
    expect(r.status).toBe(200);
    expect((await q('select status from quality_reports where id=$1', [id]))[0].status).toBe('REOPENED');
    const ev = (await q(`select actor_kind, actor_customer_id, note from quality_report_events where report_id=$1 and to_status='REOPENED'`, [id]))[0];
    expect(ev).toMatchObject({ actor_kind: 'reporter', actor_customer_id: c1, note: 'It is still wrong on my phone.' });
    const old = await mkReport(c2, 'Window ended sample report text.');
    for (const to of ['TRIAGED', 'IN_PROGRESS', 'RESOLVED']) await move(old, sup, { to });
    await client.query(`update quality_reports set updated_at = now() - interval '45 days' where id=$1`, [old]);
    expect((await call(`/customer-quality-reports/${old}/reopen`, { method: 'POST', customer: c2, body: { note: 'Too late to reopen now' } })).code).toBe('REOPEN_WINDOW_ENDED');
  });

  it('refuses a reopen that would duplicate an identical open report from the same reporter', async () => {
    const id = await mkReport(c2, 'Conflict sample report text here.');
    for (const to of ['TRIAGED', 'IN_PROGRESS', 'RESOLVED']) await move(id, sup, { to });
    const again = await call('/customer-quality-reports', { method: 'POST', customer: c2, body: body({ description: 'Conflict sample report text here.' }) });
    expect(again.status).toBe(201);
    expect((await call(`/customer-quality-reports/${id}/reopen`, { method: 'POST', customer: c2, body: { note: 'Reopen despite a new copy' } })).code).toBe('REOPEN_CONFLICT');
    expect((await q('select status from quality_reports where id=$1', [id]))[0].status).toBe('RESOLVED');
  });

  it('staff reporters see and reopen only their own reports', async () => {
    const r = await call('/staff-quality-reports', { method: 'POST', token: sup, body: body({ description: 'Staff own report sample text.' }) });
    expect(r.status).toBe(201);
    const mine = await call('/staff-quality-reports', { token: sup });
    expect(mine.json.data.map((x: { id: string }) => x.id)).toContain(r.json.data.id);
    expect((await call('/staff-quality-reports', { token: adm })).json.data.map((x: { id: string }) => x.id)).not.toContain(r.json.data.id);
    await client.query('delete from quality_reports where id=$1', [r.json.data.id]);
  });

  it('the database freezes content and history: no edit of the text, no event update or delete, no truncate; erasure still works', async () => {
    const id = await mkReport(c1, 'Immutability sample report text.');
    await move(id, sup, { to: 'TRIAGED' });
    await expect(client.query(`update quality_reports set description='changed text here' where id=$1`, [id])).rejects.toThrow(/QUALITY_REPORT_IMMUTABLE/);
    await expect(client.query(`update quality_reports set category='OTHER' where id=$1`, [id])).rejects.toThrow(/QUALITY_REPORT_IMMUTABLE/);
    await expect(client.query(`update quality_report_events set note='x' where report_id=$1`, [id])).rejects.toThrow(/QUALITY_REPORT_EVENTS_IMMUTABLE/);
    await expect(client.query(`delete from quality_report_events where report_id=$1`, [id])).rejects.toThrow(/QUALITY_REPORT_EVENTS_IMMUTABLE/);
    await expect(client.query('truncate quality_report_events')).rejects.toThrow(/TRUNCATE_DENIED/);
    const gone = await mkReport(c2, 'Erasure cascade sample report text.');
    await move(gone, sup, { to: 'TRIAGED' });
    const tmp = (await q(`insert into customers (phone, full_name) values ($1,'Erase') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]))[0].id as string;
    const mine = await mkReport(tmp, 'Erase this customer report text.');
    await move(mine, sup, { to: 'TRIAGED' });
    await client.query('delete from customers where id=$1', [tmp]);
    expect((await q('select count(*)::int n from quality_report_events where report_id=$1', [mine]))[0].n).toBe(0);
    expect((await q('select count(*)::int n from quality_reports where id=$1', [mine]))[0].n).toBe(0);
  });

  it('validates the queue filters', async () => {
    expect((await call('/platform/quality-reports?status=NOPE', { token: sup })).status).toBe(400);
    expect((await call('/platform/quality-reports?status=SUBMITTED&category=OTHER&locale=en&limit=5', { token: sup })).status).toBe(200);
    expect((await call('/platform/quality-reports/not-a-uuid', { token: sup })).status).toBe(404);
  });
});
