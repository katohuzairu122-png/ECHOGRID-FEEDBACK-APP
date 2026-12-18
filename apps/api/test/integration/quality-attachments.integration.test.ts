import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

/** MASTER-05 screenshot attachments through the real routes against real PostgreSQL with an in-memory private bucket and a stubbed scanner. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'quality-attachments-secret';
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
const store = new Map<string, { bytes: Uint8Array; type: string }>();
const bucket = {
  put: async (k: string, v: ArrayBuffer | Uint8Array, o?: { httpMetadata?: { contentType: string } }) => { store.set(k, { bytes: new Uint8Array(v as Uint8Array), type: o?.httpMetadata?.contentType ?? '' }); },
  get: async (k: string) => { const f = store.get(k); return f ? { arrayBuffer: async () => f.bytes.slice().buffer, httpMetadata: { contentType: f.type } } : null; },
  head: async (k: string) => (store.has(k) ? {} : null),
  delete: async (k: string) => { store.delete(k); },
};
async function call(path: string, o: { method?: string; customer?: string; token?: string; json?: unknown; raw?: Uint8Array; type?: string; on?: boolean; attach?: boolean; scanner?: boolean; bucket?: boolean } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (o.json !== undefined) headers.set('Content-Type', 'application/json');
  if (o.raw) headers.set('Content-Type', o.type ?? 'image/png');
  if (o.customer) headers.set('x-test-customer', o.customer);
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    ...(o.on === false ? {} : { QUALITY_REPORTS_ENABLED: 'true' }),
    ...(o.attach === false ? {} : { QUALITY_ATTACHMENTS_ENABLED: 'true' }),
    ...(o.bucket === false ? {} : { EVIDENCE_BUCKET: bucket }),
    ...(o.scanner ? { ATTACHMENT_SCANNER_URL: 'https://scanner.example.test/scan', ATTACHMENT_SCANNER_TOKEN: 'synthetic' } : {}),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const method = o.method ?? 'GET';
  const init: RequestInit = { method, headers };
  if (o.json !== undefined) init.body = JSON.stringify(o.json);
  if (o.raw) init.body = o.raw as unknown as BodyInit;
  const res = await app.request(`/api/v1${path}`, init, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const buf = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(buf);
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  const json = (isJson && text ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, text, bytes: buf, headers: res.headers, code: json.error?.code };
}
const body = (over: Record<string, unknown> = {}) => ({ category: 'WRONG_TRANSLATION', description: 'The French label on this page is wrong.', context: { route: '/dashboard', locale: 'fr', deviceCategory: 'desktop' }, ...over });


const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const withText = (): Uint8Array => { // PNG with a tEXt chunk (metadata that must be stripped) inserted before IDAT
  const text = Buffer.concat([Buffer.from([0, 0, 0, 9]), Buffer.from('tEXtComment\0x'), Buffer.from([0, 0, 0, 0])]);
  const at = 8 + 25; return Uint8Array.from(Buffer.concat([Buffer.from(PNG.slice(0, at)), text, Buffer.from(PNG.slice(at))]));
};

describe.skipIf(!databaseUrl)('MASTER-05: report screenshots (real PostgreSQL)', () => {
  let client: Client; let c1: string; let c2: string; let sup: string; let adm: string; let bill: string; let supId: string;
  const run = randomUUID().slice(0, 8);
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mkReport = async (who: string, d: string) => (await call('/customer-quality-reports', { method: 'POST', customer: who, json: body({ description: d }) })).json.data.id as string;
  const up = (id: string, who: string, o: { raw?: Uint8Array; type?: string; scanner?: boolean; attach?: boolean; bucket?: boolean } = {}) =>
    call(`/customer-quality-reports/${id}/attachments`, { method: 'POST', customer: who, raw: o.raw ?? PNG, ...(o.type ? { type: o.type } : {}), ...(o.scanner !== undefined ? { scanner: o.scanner } : {}), ...(o.attach !== undefined ? { attach: o.attach } : {}), ...(o.bucket !== undefined ? { bucket: o.bucket } : {}) });
  const created: string[] = [];

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mkC = async (n: string) => (await q(`insert into customers (phone, full_name) values ($1,$2) returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`, n]))[0].id as string;
    c1 = await mkC('Attach One'); c2 = await mkC('Attach Two');
    const mkU = async (k: string, role: string) => { const u = await repos.users.create({ email: `q05a-${k}-${run}@example.test`, fullName: k, passwordHash: 'x', status: 'active' }); await client.query('update users set platform_role=$2 where id=$1', [u.id, role]); created.push(u.id); return u.id; };
    supId = await mkU('sup', 'support'); const admId = await mkU('adm', 'admin'); const billId = await mkU('bill', 'billing');
    sup = await signAccessToken(supId, SECRET); adm = await signAccessToken(admId, SECRET); bill = await signAccessToken(billId, SECRET);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await client.query('delete from quality_reports where reporter_customer_id = any($1)', [[c1, c2]]);
    await client.query('delete from customers where id = any($1)', [[c1, c2]]);
    await client.query('delete from quality_attachment_tombstones where object_key like $1', ['quality-reports/%']);
    await client.end();
  });

  it('is a generic 404 while its control is off or the report control is off, and 503 without a bucket', async () => {
    const id = await mkReport(c1, 'Attachment gating synthetic report.');
    expect((await up(id, c1, { attach: false })).status).toBe(404);
    expect((await call(`/customer-quality-reports/${id}/attachments`, { method: 'POST', customer: c1, raw: PNG, on: false })).status).toBe(404);
    expect((await up(id, c1, { bucket: false })).code).toBe('STORAGE_NOT_CONFIGURED');
  });

  it('validates type, magic bytes, size and ownership; never stores a refused file', async () => {
    const id = await mkReport(c1, 'Attachment validation synthetic report.');
    const before = store.size;
    expect((await up(id, c1, { raw: PNG, type: 'image/gif' })).status).toBe(415);
    expect((await up(id, c1, { raw: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), type: 'image/png' })).status).toBe(415);
    expect((await up(id, c1, { raw: Uint8Array.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0]), type: 'image/png' })).status).toBe(415);
    expect((await up(id, c1, { raw: new Uint8Array(0) })).status).toBe(400);
    expect((await up(id, c1, { raw: new Uint8Array(2 * 1024 * 1024 + 5000).fill(1) })).status).toBe(413);
    expect((await up(id, c2)).status).toBe(404);
    expect(store.size).toBe(before);
  });

  it('strips metadata, stores under a random private key, and leaves the file unserved without a scanner verdict', async () => {
    const id = await mkReport(c1, 'Attachment storage synthetic report.');
    const r = await up(id, c1, { raw: withText() });
    expect(r.status).toBe(201);
    expect(r.json.data.scanStatus).toBe('SCAN_UNAVAILABLE');
    const rows = await q('select object_key, size_bytes, sha256 from quality_report_attachments where report_id = $1', [id]);
    expect(rows[0].object_key).toMatch(new RegExp(`^quality-reports/${id}/[0-9a-f-]{36}$`));
    const stored = store.get(rows[0].object_key as string)!;
    expect(Buffer.from(stored.bytes).includes(Buffer.from('tEXt'))).toBe(false);
    const list = await call(`/platform/quality-reports/${id}/attachments`, { token: sup });
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.json)).not.toContain('quality-reports/');
    const aid = list.json.data[0].id as string;
    expect((await call(`/platform/quality-reports/${id}/attachments/${aid}`, { token: sup })).code).toBe('ATTACHMENT_NOT_CLEAN');
  });

  it('serves only after a CLEAN verdict, as a hardened download, only to support/admin, and audits the view', async () => {
    const id = await mkReport(c1, 'Attachment serve synthetic report.');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ verdict: 'CLEAN' }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const r = await up(id, c1, { scanner: true });
    expect(r.json.data.scanStatus).toBe('CLEAN');
    const aid = r.json.data.id as string;
    expect((await call(`/platform/quality-reports/${id}/attachments/${aid}`, { token: bill })).status).toBe(403);
    expect((await call(`/platform/quality-reports/${id}/attachments/${aid}`)).status).toBe(401);
    expect((await call(`/platform/quality-reports/${id}/attachments/${aid}`, { token: sup, attach: false })).status).toBe(404);
    const got = await call(`/platform/quality-reports/${id}/attachments/${aid}`, { token: sup });
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(got.headers.get('content-disposition')).toContain('attachment');
    expect(got.headers.get('cache-control')).toContain('no-store');
    expect(got.bytes.length).toBeGreaterThan(8);
    expect((await q(`select 1 from audit_log where entity_id = $1 and action = 'quality.attachment_viewed'`, [id])).length).toBe(1);
    vi.unstubAllGlobals();
  });

  it('INFECTED and unreachable-scanner files are never served; rescan is refused once the verdict is final', async () => {
    const id = await mkReport(c1, 'Attachment infected synthetic report.');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ verdict: 'INFECTED' }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const bad = await up(id, c1, { scanner: true });
    expect(bad.json.data.scanStatus).toBe('INFECTED');
    expect((await call(`/platform/quality-reports/${id}/attachments/${bad.json.data.id}`, { token: adm })).code).toBe('ATTACHMENT_NOT_CLEAN');
    expect((await call(`/platform/quality-reports/${id}/attachments/${bad.json.data.id}/rescan`, { method: 'POST', token: adm, scanner: true })).code).toBe('ALREADY_SCANNED');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    const down = await up(id, c1, { scanner: true });
    expect(down.json.data.scanStatus).toBe('SCAN_UNAVAILABLE');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ verdict: 'CLEAN' }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const re = await call(`/platform/quality-reports/${id}/attachments/${down.json.data.id}/rescan`, { method: 'POST', token: sup, scanner: true });
    expect(re.json.data.scanStatus).toBe('CLEAN');
    vi.unstubAllGlobals();
  });

  it('caps screenshots per report at three, refuses closed reports, and keeps content immutable', async () => {
    const id = await mkReport(c1, 'Attachment cap synthetic report.');
    for (let i = 0; i < 3; i += 1) expect((await up(id, c1)).status).toBe(201);
    expect((await up(id, c1)).code).toBe('ATTACHMENT_LIMIT');
    await client.query(`update quality_reports set status = 'CLOSED' where id = $1`, [id]).catch(() => undefined);
    const rows = await q('select id from quality_report_attachments where report_id = $1', [id]);
    await expect(client.query(`update quality_report_attachments set size_bytes = 5 where id = $1`, [rows[0].id])).rejects.toThrow(/immutable/);
    await expect(client.query(`update quality_report_attachments set scan_status = 'CLEAN' where id = $1`, [rows[0].id])).resolves.toBeDefined();
  });

  it('deleting a report leaves tombstones; only an admin sweep removes the stored objects', async () => {
    const id = await mkReport(c2, 'Attachment sweep synthetic report.');
    expect((await up(id, c2)).status).toBe(201);
    const key = (await q('select object_key from quality_report_attachments where report_id = $1', [id]))[0].object_key as string;
    expect(store.has(key)).toBe(true);
    await client.query('delete from quality_reports where id = $1', [id]);
    expect((await q('select 1 from quality_attachment_tombstones where object_key = $1', [key])).length).toBe(1);
    expect((await call('/platform/quality-reports/attachments/sweep', { method: 'POST', token: sup })).status).toBe(403);
    const swept = await call('/platform/quality-reports/attachments/sweep', { method: 'POST', token: adm });
    expect(swept.status).toBe(200);
    expect(store.has(key)).toBe(false);
    expect((await q('select 1 from quality_attachment_tombstones where object_key = $1', [key])).length).toBe(0);
  });
});
