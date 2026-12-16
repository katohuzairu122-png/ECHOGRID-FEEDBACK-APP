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
import { createCustomerTranslationNoticeRoutes, platformTranslationGovernanceRoutes, staffTranslationNoticeRoutes } from '../../src/translation/translation-governance.routes';
import type { CustomerAuthVariables } from '../../src/middleware/customer-authenticate';
import { getReviewedLocaleRevision, TRANSLATION_NOTICE_VERSION } from '@echo-grid-feedback/shared-types';

/** I18N-GOV-02C/02E/02F against real PostgreSQL through the real routes. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'translation-governance-secret';
const fakeCustomerAuth = createMiddleware<{ Bindings: Bindings; Variables: CustomerAuthVariables }>(async (c, next) => {
  const id = c.req.header('x-test-customer');
  if (!id) return c.body(null, 401);
  c.set('customerId', id);
  await next();
});
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/customer-translation-notice', createCustomerTranslationNoticeRoutes(fakeCustomerAuth as never));
app.route('/api/v1/staff-translation-notice', staffTranslationNoticeRoutes);
app.route('/api/v1/platform/translation-governance', platformTranslationGovernanceRoutes);
app.onError(errorHandler);

type Json = { data?: any; error?: { code?: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(path: string, o: { method?: string; customer?: string; token?: string; body?: unknown; flags?: Record<string, string> } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (o.customer) headers.set('x-test-customer', o.customer);
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    ...(o.flags ?? { TRANSLATION_NOTICE_ENABLED: 'true', TRANSLATION_GOVERNANCE_ENABLED: 'true' }),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method: o.method ?? 'GET', headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, text, code: json.error?.code };
}
const ack = (locale = 'de') => ({ locale, noticeVersion: TRANSLATION_NOTICE_VERSION });

describe.skipIf(!databaseUrl)('I18N-GOV-02C/02E/02F (real PostgreSQL)', () => {
  let client: Client; let c1: string; let sup: string; let adm: string; let adm2: string; let bill: string; let none: string; let supId: string;
  const run = randomUUID().slice(0, 8);
  const key = `common.gov02.k${run}`;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const created: string[] = [];
  const mk = (body: Record<string, unknown> = {}) => call('/platform/translation-governance/corrections', { method: 'POST', token: sup, body: { locale: 'de', translationKey: key, proposedText: 'Ein Problem melden', ...body } });
  const move = (id: string, token: string, b: Record<string, unknown>) => call(`/platform/translation-governance/corrections/${id}/transition`, { method: 'POST', token, body: b });

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    c1 = (await q(`insert into customers (phone, full_name) values ($1,$2) returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`, 'Gov Two']))[0].id as string;
    const mkUser = async (k: string, role?: string) => {
      const u = await repos.users.create({ email: `g02-${k}-${run}@example.test`, fullName: k, passwordHash: 'x', status: 'active' });
      if (role) await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      created.push(u.id); return u.id;
    };
    supId = await mkUser('sup', 'support'); const admId = await mkUser('adm', 'admin'); const adm2Id = await mkUser('adm2', 'admin'); const billId = await mkUser('bill', 'billing'); const noneId = await mkUser('none');
    sup = await signAccessToken(supId, SECRET); adm = await signAccessToken(admId, SECRET); adm2 = await signAccessToken(adm2Id, SECRET); bill = await signAccessToken(billId, SECRET); none = await signAccessToken(noneId, SECRET);
  });
  afterAll(async () => {
    await client.query('delete from customers where id = $1', [c1]);
    await client.end();
  });

  it('both controls are fail-closed: a generic 404 before authentication, whatever the credentials', async () => {
    for (const flags of [{}, { TRANSLATION_NOTICE_ENABLED: 'TRUE', TRANSLATION_GOVERNANCE_ENABLED: ' true' }]) {
      expect((await call('/customer-translation-notice', { method: 'POST', customer: c1, body: ack(), flags })).status).toBe(404);
      expect((await call('/staff-translation-notice', { method: 'POST', token: sup, body: ack(), flags })).status).toBe(404);
      expect((await call('/platform/translation-governance/overview', { token: adm, flags })).status).toBe(404);
    }
    expect((await call('/customer-translation-notice', { method: 'POST', body: ack() })).status).toBe(401);
    expect((await call('/platform/translation-governance/overview')).status).toBe(401);
  });

  it('02C: a customer and a staff user acknowledge once per language and version; en and unknown notices are refused', async () => {
    const a = await call('/customer-translation-notice', { method: 'POST', customer: c1, body: ack() });
    expect(a.status).toBe(200); expect(a.json.data.recorded).toBe(true);
    expect((await call('/customer-translation-notice', { method: 'POST', customer: c1, body: ack() })).json.data.recorded).toBe(false); // idempotent
    expect((await call('/staff-translation-notice', { method: 'POST', token: sup, body: ack('hi') })).json.data.recorded).toBe(true);
    const en = await call('/customer-translation-notice', { method: 'POST', customer: c1, body: ack('en') });
    expect(en.status).toBe(422); expect(en.code).toBe('NOTICE_NOT_APPLICABLE');
    for (const bad of [{ ...ack(), customerId: randomUUID() }, { locale: 'de', noticeVersion: 'old' }, { locale: 'xx', noticeVersion: TRANSLATION_NOTICE_VERSION }]) {
      expect((await call('/customer-translation-notice', { method: 'POST', customer: c1, body: bad })).status).toBe(400);
    }
    const rows = await q('select customer_id, user_id, locale from translation_notice_acknowledgements where customer_id = $1 or user_id = $2', [c1, supId]);
    expect(rows).toHaveLength(2);
    await expect(client.query(`update translation_notice_acknowledgements set locale = 'fr' where customer_id = $1`, [c1])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('truncate translation_notice_acknowledgements')).rejects.toThrow(/TRUNCATE_DENIED/);
  });

  it('02F: only support and admin read the overview, which lists the 12 languages as AI_TRANSLATED with no evidence records', async () => {
    for (const t of [bill, none]) expect((await call('/platform/translation-governance/overview', { token: t })).status).toBe(403);
    const o = await call('/platform/translation-governance/overview', { token: sup });
    expect(o.status).toBe(200);
    expect(o.json.data.languages).toHaveLength(12);
    for (const l of o.json.data.languages) { expect(l.class).toBe('AI_TRANSLATED'); expect(l.revision).toMatch(/^sha256:[0-9a-f]{64}$/); }
    expect(o.json.data.evidence).toEqual({ aiValidationRecords: 0, communityReviewRecords: 0 });
    expect(o.text).not.toMatch(/reporter|description|proposedText/);
  });

  it('02E: the workflow moves in order, approval and release are administrator-only, the proposer cannot approve, and the history is append-only', async () => {
    expect((await call('/platform/translation-governance/corrections', { method: 'POST', token: bill, body: { locale: 'de', translationKey: key, proposedText: 'x' } })).status).toBe(403);
    expect((await mk({ locale: 'en' })).status).toBe(400);
    const created1 = await mk(); expect(created1.status).toBe(201);
    const id = created1.json.data.id as string;
    const row = (await q('select catalogue_revision, status from translation_corrections where id = $1', [id]))[0];
    expect(row.catalogue_revision).toBe(getReviewedLocaleRevision('de')); expect(row.status).toBe('REPORTED');
    expect((await move(id, adm, { to: 'APPROVED' })).code).toBe('ILLEGAL_TRANSITION');
    expect((await move(id, sup, { to: 'VALIDATION' })).status).toBe(200);
    expect((await move(id, sup, { to: 'REVIEW' })).status).toBe(200);
    expect((await move(id, sup, { to: 'APPROVED' })).code).toBe('ADMIN_ONLY');
    expect((await move(id, adm, { to: 'APPROVED' })).status).toBe(200); // proposer was support, approver is a different administrator
    expect((await move(id, adm, { to: 'REJECTED' })).code).toBe('VALIDATION_ERROR'); // a rejection needs a reason
    expect((await move(id, adm, { to: 'CORRECTED' })).status).toBe(200);
    // The catalogue revision has not changed since the proposal, so a release is refused: the hash must have been regenerated first.
    expect((await move(id, adm, { to: 'RELEASED', releaseReference: 'pr:governed-change-1' })).code).toBe('REVISION_NOT_REGENERATED');
    await client.query(`alter table translation_corrections disable trigger translation_corrections_guard_trg`);
    await client.query(`update translation_corrections set catalogue_revision = $2 where id = $1`, [id, `sha256:${'a'.repeat(64)}`]);
    await client.query(`alter table translation_corrections enable always trigger translation_corrections_guard_trg`);
    expect((await move(id, sup, { to: 'RELEASED', releaseReference: 'pr:governed-change-1' })).code).toBe('ADMIN_ONLY');
    expect((await move(id, adm2, { to: 'RELEASED', releaseReference: 'pr:governed-change-1' })).status).toBe(200);
    expect((await move(id, adm, { to: 'REJECTED', note: 'late' })).code).toBe('ILLEGAL_TRANSITION');
    const d = await call(`/platform/translation-governance/corrections/${id}`, { token: sup });
    expect(d.json.data.status).toBe('RELEASED'); expect(d.json.data.releaseReference).toBe('pr:governed-change-1');
    expect(d.json.data.events.map((e: { to: string }) => e.to)).toEqual(['REPORTED', 'VALIDATION', 'REVIEW', 'APPROVED', 'CORRECTED', 'RELEASED']);
    expect((await q(`select count(*)::int as n from audit_log where entity_id = $1 and action like 'translation.%'`, [id]))[0].n).toBe(6);
    const audit = (await q(`select metadata from audit_log where entity_id = $1`, [id])).map((r) => JSON.stringify(r.metadata)).join();
    expect(audit).not.toMatch(/Ein Problem melden/); // no proposed text in the audit trail
    await expect(client.query('update translation_corrections set proposed_text = $2 where id = $1', [id, 'changed'])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('delete from translation_corrections where id = $1', [id])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('update translation_correction_events set note = $2 where correction_id = $1', [id, 'x'])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('delete from translation_correction_events where correction_id = $1', [id])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('truncate translation_corrections cascade')).rejects.toThrow(/TRUNCATE_DENIED/);
  });

  it('02E: a proposer cannot approve their own correction (an administrator who proposed it)', async () => {
    const mine = await call('/platform/translation-governance/corrections', { method: 'POST', token: adm, body: { locale: 'tr', translationKey: `${key}.own`, proposedText: 'Sorun bildir' } });
    const id = mine.json.data.id as string;
    await move(id, adm, { to: 'VALIDATION' }); await move(id, adm, { to: 'REVIEW' });
    expect((await move(id, adm, { to: 'APPROVED' })).code).toBe('APPROVER_MUST_DIFFER');
    expect((await move(id, adm2, { to: 'APPROVED' })).status).toBe(200);
  });

  it('02E: a rejection with a reason is terminal; the queue filters by status and language', async () => {
    const id = (await mk({ translationKey: `${key}.rej` })).json.data.id as string;
    expect((await move(id, sup, { to: 'REJECTED', note: 'the source text is already correct' })).status).toBe(200);
    expect((await move(id, sup, { to: 'VALIDATION' })).code).toBe('ILLEGAL_TRANSITION');
    const list = await call('/platform/translation-governance/corrections?status=REJECTED&locale=de', { token: sup });
    expect(list.json.data.rows.map((r: { id: string }) => r.id)).toContain(id);
    expect((await call('/platform/translation-governance/corrections?locale=en', { token: sup })).status).toBe(400);
    expect((await call(`/platform/translation-governance/corrections/${randomUUID()}`, { token: sup })).status).toBe(404);
  });
});
