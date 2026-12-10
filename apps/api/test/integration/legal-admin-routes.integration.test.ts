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
import { publicLegalDocumentRoutes } from '../../src/public/legal-documents.routes';

/**
 * LEGAL-CENTER-01C against the REAL routes, REAL JWT verification and REAL Postgres (a disposable database; never shared).
 * It proves the console's server contract: only a platform admin reaches governance, the lifecycle and separation of duties are
 * enforced by the API and the database (not by the client), a translation needs its own approval, published text is immutable,
 * history stays unchanged, the audit trail is accurate, and the anonymous public API never returns a draft.
 * All text is synthetic and uses a per-run jurisdiction code; nothing here is a real legal document.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'lc01c-staff-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/legal', platformLegalDocumentRoutes);
app.route('/api/v1/public/legal', publicLegalDocumentRoutes);
app.onError(errorHandler);

async function call(path: string, o: { method?: string; token?: string; body?: unknown } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json' });
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    PUBLIC_RATE_LIMITER: { limit: async () => ({ success: true }) }, API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method: o.method ?? 'GET', headers, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  let json: { data?: any; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain */ }
  return { status: res.status, text, data: json.data as any, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('LEGAL-CENTER-01C admin routes (real Postgres)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const tok: Record<string, string> = {};
  // Legal rows are append-only, so each run takes a random 2-letter prefix (676 x 36 codes) to avoid colliding with earlier runs.
  const PREFIX = String.fromCharCode(65 + Math.floor(Math.random() * 26)) + String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const jur = (n: number) => `ZY-${PREFIX}${n.toString(36).toUpperCase()}`;
  let seq = 0;
  const nextJur = () => jur((seq += 1));
  const asAdmin = (who: 'author' | 'reviewer' | 'publisher') => tok[who]!;
  const draft = (j: string, extra: Record<string, unknown> = {}) =>
    call('/platform/legal/versions', { method: 'POST', token: asAdmin('author'), body: { slug: 'survey-research-terms', locale: 'en', jurisdiction: j, title: 'SYNTHETIC TEST TERMS', body: '# Synthetic\n\nTEST FIXTURE ONLY.', ...extra } });

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    const make = async (label: string, role: string | null) => {
      const id = (await client.query<{ id: string }>(
        'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [`lc01c-${label}-${run}@example.test`, 'unused', label, 'active', role])).rows[0]!.id;
      tok[label] = await signAccessToken(id, SECRET);
      return id;
    };
    await make('author', 'admin'); await make('reviewer', 'admin'); await make('publisher', 'admin');
    await make('support', 'support'); await make('billing', 'billing'); await make('nobody', null);
  });
  afterAll(async () => { await client?.end(); });

  it('denies unauthenticated callers and every non-admin role on every governance path', async () => {
    expect((await call('/platform/legal/documents')).status).toBe(401);
    for (const who of ['support', 'billing', 'nobody']) {
      for (const [method, path] of [['GET', '/platform/legal/documents'], ['GET', '/platform/legal/documents/survey-research-terms/versions'],
        ['POST', '/platform/legal/versions'], ['POST', `/platform/legal/versions/${randomUUID()}/approve`], ['POST', `/platform/legal/versions/${randomUUID()}/publish`]] as const) {
        const r = await call(path, { method, token: tok[who]!, ...(method === 'POST' ? { body: {} } : {}) });
        expect(r.status, `${who} ${method} ${path}`).toBe(403);
      }
    }
  });

  it('lists all fourteen documents in the registry without any body text', async () => {
    const r = await call('/platform/legal/documents', { token: asAdmin('author') });
    expect(r.status).toBe(200);
    expect(r.data).toHaveLength(14);
    expect(r.data.map((d: any) => d.slug)).toContain('legal-contact-notices');
    for (const d of r.data) for (const v of d.versions) expect(v).not.toHaveProperty('body');
  });

  it('runs draft -> edit -> submit -> approve -> publish through the API with an exact audit trail, and never shows the draft publicly', async () => {
    const j = nextJur();
    const created = await draft(j);
    expect(created.status).toBe(201);
    const id = created.data.id as string;
    expect(created.data.status).toBe('draft');
    expect((await call(`/platform/legal/versions/${id}`, { token: asAdmin('author') })).data.slug).toBe('survey-research-terms');

    const edited = await call(`/platform/legal/versions/${id}`, { method: 'PATCH', token: asAdmin('author'), body: { body: '# Synthetic\n\nTEST FIXTURE ONLY, edited.' } });
    expect(edited.status).toBe(200);
    expect((await call(`/platform/legal/versions/${id}`, { method: 'PATCH', token: asAdmin('reviewer'), body: { title: 'x' } })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');

    // The draft is invisible to the anonymous API in every way.
    const pub = async () => (await call(`/public/legal/survey-research-terms?locale=en&jurisdiction=${j}`)).data.published;
    expect(await pub()).toBeNull();
    expect((await call(`/public/legal/survey-research-terms/versions/${id}`)).status).toBe(404);

    // Invalid transitions are refused by the API.
    expect((await call(`/platform/legal/versions/${id}/approve`, { method: 'POST', token: asAdmin('reviewer'), body: {} })).code).toBe('LEGAL_STATE_CONFLICT');
    expect((await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: '2031-01-01' } })).code).toBe('LEGAL_STATE_CONFLICT');

    expect((await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('reviewer') })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');
    expect((await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('author') })).data.status).toBe('in_review');
    expect(await pub()).toBeNull();

    // The author can neither approve nor return their own version.
    expect((await call(`/platform/legal/versions/${id}/approve`, { method: 'POST', token: asAdmin('author'), body: {} })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');
    expect((await call(`/platform/legal/versions/${id}/return`, { method: 'POST', token: asAdmin('author'), body: { reason: 'self' } })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');

    const approved = await call(`/platform/legal/versions/${id}/approve`, { method: 'POST', token: asAdmin('reviewer'), body: { legalReviewReference: 'SYNTHETIC-REF-1' } });
    expect(approved.data.status).toBe('approved');
    expect(approved.data.legalReviewReference).toBe('SYNTHETIC-REF-1');
    expect(await pub()).toBeNull();

    // Publication needs a real date and a person other than the author.
    expect((await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('author'), body: { effectiveDate: '2031-01-01' } })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');
    expect((await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: 'not-a-date' } })).status).toBe(422);
    const published = await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: '2031-01-01' } });
    expect(published.data.status).toBe('published');
    expect(published.data.effectiveDate).toBe('2031-01-01');
    expect((await pub()).versionId).toBe(id);

    // Published text is immutable through the API.
    expect((await call(`/platform/legal/versions/${id}`, { method: 'PATCH', token: asAdmin('author'), body: { body: 'changed' } })).code).toBe('LEGAL_STATE_CONFLICT');
    expect((await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('author') })).code).toBe('LEGAL_STATE_CONFLICT');

    const events = await call(`/platform/legal/versions/${id}/events`, { token: asAdmin('author') });
    expect(events.data.map((e: any) => e.event)).toEqual(['created', 'edited', 'submitted', 'approved', 'published']);
    expect(events.data.every((e: any) => typeof e.actorUserId === 'string')).toBe(true);
  });

  it('keeps historical versions unchanged when a newer version is published, and marks the old one superseded', async () => {
    const j = nextJur();
    const publish = async (text: string, date: string) => {
      const d = await draft(j, { body: text });
      const id = d.data.id as string;
      await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('author') });
      await call(`/platform/legal/versions/${id}/approve`, { method: 'POST', token: asAdmin('reviewer'), body: {} });
      const p = await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: date } });
      expect(p.status).toBe(200);
      return id;
    };
    const first = await publish('FIRST SYNTHETIC TEXT', '2031-02-01');
    const second = await publish('SECOND SYNTHETIC TEXT', '2031-06-01');
    const oldVersion = await call(`/public/legal/survey-research-terms/versions/${first}`);
    expect(oldVersion.data.body).toBe('FIRST SYNTHETIC TEXT');
    expect(oldVersion.data.status).toBe('superseded');
    const history = (await call('/public/legal/survey-research-terms/history')).data.filter((v: any) => v.jurisdiction === j);
    expect(history.map((v: any) => v.versionNo)).toEqual([2, 1]);
    expect(history.find((v: any) => v.versionId === second).status).toBe('published');
    // The public projection never carries administrator identities.
    expect(JSON.stringify(history)).not.toMatch(/authorUserId|approvedBy|publishedBy|legalReviewReference/);
  });

  it('requires a translation its own approval before it can be published, and records it separately', async () => {
    const j = nextJur();
    const d = await draft(j, { locale: 'fr', governingLocale: 'en', body: 'TRADUCTION SYNTHETIQUE' });
    const id = d.data.id as string;
    expect(d.data.translationStatus).toBe('draft');
    await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('author') });
    await call(`/platform/legal/versions/${id}/approve`, { method: 'POST', token: asAdmin('reviewer'), body: {} });
    const blocked = await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: '2031-03-01' } });
    expect(blocked.code).toBe('LEGAL_STATE_CONFLICT');
    expect((await call(`/platform/legal/versions/${id}/translation-status`, { method: 'POST', token: asAdmin('author'), body: { status: 'approved' } })).code).toBe('LEGAL_SEPARATION_OF_DUTIES');
    expect((await call(`/platform/legal/versions/${id}/translation-status`, { method: 'POST', token: asAdmin('reviewer'), body: { status: 'approved' } })).data.translationStatus).toBe('approved');
    expect((await call(`/platform/legal/versions/${id}/publish`, { method: 'POST', token: asAdmin('publisher'), body: { effectiveDate: '2031-03-01' } })).data.status).toBe('published');
    const events = (await call(`/platform/legal/versions/${id}/events`, { token: asAdmin('author') })).data.map((e: any) => e.event);
    expect(events).toContain('translation_status_changed');
  });

  it('returns an in-review version to draft with a recorded reason and lets the author edit again', async () => {
    const j = nextJur();
    const id = (await draft(j)).data.id as string;
    await call(`/platform/legal/versions/${id}/submit`, { method: 'POST', token: asAdmin('author') });
    expect((await call(`/platform/legal/versions/${id}/return`, { method: 'POST', token: asAdmin('reviewer'), body: {} })).status).toBe(400);
    const back = await call(`/platform/legal/versions/${id}/return`, { method: 'POST', token: asAdmin('reviewer'), body: { reason: 'Clause 2 needs correction.' } });
    expect(back.data.status).toBe('draft');
    expect((await call(`/platform/legal/versions/${id}`, { method: 'PATCH', token: asAdmin('author'), body: { title: 'SYNTHETIC CORRECTED' } })).data.title).toBe('SYNTHETIC CORRECTED');
    const events = (await call(`/platform/legal/versions/${id}/events`, { token: asAdmin('author') })).data;
    expect(events.find((e: any) => e.event === 'returned').details.reason).toBe('Clause 2 needs correction.');
  });

  it('refuses a second open version for the same document, language and jurisdiction, and unknown documents', async () => {
    const j = nextJur();
    expect((await draft(j)).status).toBe(201);
    expect((await draft(j)).code).toBe('LEGAL_STATE_CONFLICT');
    expect((await call('/platform/legal/documents/not-a-document/versions', { token: asAdmin('author') })).status).toBe(404);
    expect((await call('/platform/legal/versions/not-a-uuid', { token: asAdmin('author') })).status).toBe(404);
  });
});
