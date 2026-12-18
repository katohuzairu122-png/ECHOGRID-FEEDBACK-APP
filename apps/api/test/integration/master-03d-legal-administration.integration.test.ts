/* eslint-disable @typescript-eslint/no-explicit-any -- loose JSON in route assertions */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { signAccessToken } from '../../src/auth/jwt';
import { platformLegalDocumentRoutes } from '../../src/platform/legal-documents.routes';

/** MASTER-03D legal administration views over the real routes and a real PostgreSQL. All text is synthetic. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'm03d-staff-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/legal', platformLegalDocumentRoutes);
app.onError(errorHandler);

async function call(path: string, o: { method?: string; token?: string; body?: unknown } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json' });
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method: o.method ?? 'GET', headers, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  let json: { data?: any; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain */ }
  return { status: res.status, data: json.data as any, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('MASTER-03D legal administration (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const tok: Record<string, string> = {}; const ids: Record<string, string> = {};
  const PREFIX = String.fromCharCode(65 + Math.floor(Math.random() * 26)) + String.fromCharCode(65 + Math.floor(Math.random() * 26));
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    for (const [label, role] of [['author', 'admin'], ['reviewer', 'admin'], ['support', 'support'], ['nobody', null]] as const) {
      const id = (await client.query<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id', [`m03d-${label}-${run}@example.test`, 'unused', label, 'active', role])).rows[0]!.id;
      tok[label] = await signAccessToken(id, SECRET); ids[label] = id;
    }
  });
  afterAll(async () => { await client?.end(); });

  it('is administrator-only on every new path', async () => {
    for (const path of ['/platform/legal/overview', '/platform/legal/audit-history', '/platform/legal/translation-reports', `/platform/legal/compare?from=${randomUUID()}&to=${randomUUID()}`]) {
      expect((await call(path)).status, path).toBe(401);
      for (const who of ['support', 'nobody']) expect((await call(path, { token: tok[who]! })).status, `${who} ${path}`).toBe(403);
    }
    expect((await call('/platform/legal/translation-reports', { method: 'POST', token: tok.support!, body: {} })).status).toBe(403);
  });

  it('reports localization status for every language and serves each available provisional catalogue with its direction and provenance', async () => {
    const overview = await call('/platform/legal/overview', { token: tok.author! });
    expect(overview.status).toBe(200);
    expect(overview.data.previewLocales.map((l: any) => l.locale)).toEqual(['en', 'es', 'fr', 'ar', 'hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans']);
    expect(overview.data.previewLocales.find((l: any) => l.locale === 'en')).toMatchObject({ available: true, provenance: 'authoritative_source' });
    expect(overview.data.documents).toHaveLength(14);
    expect(overview.data.acceptance).toHaveProperty('businessAgreement');
    for (const l of overview.data.previewLocales.filter((x: any) => x.available)) {
      const p = await call(`/platform/legal/prelaunch-preview?locale=${l.locale}`, { token: tok.author! });
      expect(p.status, l.locale).toBe(200);
      expect(p.data.documents).toHaveLength(14);
      expect(p.data.professionallyCertified).toBe(false);
      expect(p.data.direction).toBe(['ar', 'ur'].includes(l.locale) ? 'rtl' : 'ltr');
      expect(p.data.provenance).toBe(l.locale === 'en' ? 'authoritative_source' : 'machine_assisted_draft');
    }
    expect((await call('/platform/legal/prelaunch-preview?locale=xx', { token: tok.author! })).status).toBe(400);
  });

  it('compares two versions of the same document and language, advisory only, and refuses other pairs', async () => {
    const mk = (jurisdiction: string, locale: string, body: string) => call('/platform/legal/versions', { method: 'POST', token: tok.author!, body: { slug: 'survey-research-terms', locale, jurisdiction, title: 'SYNTHETIC', body } });
    const a = await mk(`ZX-${PREFIX}1`, 'en', 'Line one\nParticipation is voluntary.\nLine three');
    const b = await mk(`ZX-${PREFIX}2`, 'en', 'Line one\nEligibility and age rules apply.\nLine three');
    const f = await mk(`ZX-${PREFIX}3`, 'fr', 'Ligne un');
    expect([a.status, b.status, f.status]).toEqual([201, 201, 201]);
    const diff = await call(`/platform/legal/compare?from=${a.data.id}&to=${b.data.id}`, { token: tok.reviewer! });
    expect(diff.status).toBe(200);
    expect(diff.data.counts).toEqual({ added: 1, removed: 1, unchanged: 2 });
    expect(diff.data.materialChange).toEqual({ advisory: true, suggestion: 'review_as_material' });
    expect((await call(`/platform/legal/compare?from=${a.data.id}&to=${a.data.id}`, { token: tok.reviewer! })).data.materialChange.suggestion).toBe('no_change');
    const bad = await call(`/platform/legal/compare?from=${a.data.id}&to=${f.data.id}`, { token: tok.reviewer! });
    expect(bad.status).toBe(422);
    expect(bad.code).toBe('LEGAL_COMPARE_MISMATCH');
    expect((await call(`/platform/legal/compare?from=${a.data.id}&to=${randomUUID()}`, { token: tok.reviewer! })).status).toBe(404);
    expect((await call('/platform/legal/compare?from=x&to=y', { token: tok.reviewer! })).status).toBe(400);
  });

  it('records translation-error reports as work items, decided by an administrator, and audits each step', async () => {
    const bad = await call('/platform/legal/translation-reports', { method: 'POST', token: tok.author!, body: { slug: 'terms-of-service', locale: 'fr', issue: 'x' } });
    expect(bad.status).toBe(400);
    const made = await call('/platform/legal/translation-reports', { method: 'POST', token: tok.author!, body: { slug: 'terms-of-service', locale: 'fr', sectionNo: 3, issue: 'The term for eligibility is mistranslated.', suggestedText: 'admissibilité' } });
    expect(made.status).toBe(201);
    const id = made.data.id as string;
    expect((await call('/platform/legal/translation-reports?status=open', { token: tok.reviewer! })).data.some((r: any) => r.id === id)).toBe(true);
    expect((await call(`/platform/legal/translation-reports/${id}/decision`, { method: 'POST', token: tok.reviewer!, body: { to: 'resolved', note: 'too early' } })).status).toBe(409);
    expect((await call(`/platform/legal/translation-reports/${id}/decision`, { method: 'POST', token: tok.reviewer!, body: { to: 'accepted', note: 'Confirmed by review.' } })).status).toBe(200);
    expect((await call(`/platform/legal/translation-reports/${id}/decision`, { method: 'POST', token: tok.reviewer!, body: { to: 'resolved', note: 'Corrected in the next draft.' } })).status).toBe(200);
    expect((await call(`/platform/legal/translation-reports/${id}/decision`, { method: 'POST', token: tok.reviewer!, body: { to: 'rejected', note: 'again' } })).status).toBe(409);
    const actions = (await client.query(`select action from audit_log where entity_id = $1 order by created_at`, [id])).rows.map((r) => r.action);
    expect(actions).toEqual(['legal.translation_report_created', 'legal.translation_report_decided', 'legal.translation_report_decided']);
    const history = await call('/platform/legal/audit-history', { token: tok.reviewer! });
    expect(history.status).toBe(200);
    expect(history.data.some((r: any) => r.entityId === id)).toBe(true);
  });
});
