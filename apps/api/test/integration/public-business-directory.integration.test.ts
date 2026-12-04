import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { publicBusinessDirectoryRoutes } from '../../src/public/business-directory.routes';
import { BusinessProfileService, type ProfileActor } from '../../src/business-profile/business-profile.service';

/**
 * A11 public business directory through the REAL route and PostgreSQL. Discovery REQUIRES the business's explicit opt-in: only a BDPN profile that was
 * submitted by the business and approved by a platform reviewer (state `published`) appears, and only while the business is active and not deleted.
 */
const databaseUrl = process.env.DATABASE_URL;
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/public/businesses', publicBusinessDirectoryRoutes);
app.onError(errorHandler);

type Card = { handle: string; name: string; summary: string | null; category: { key: string; name: string } | null; logoKey: string | null; city: string | null; countryCode: string | null; joinable: boolean; verified: boolean };
type Resp<T> = { status: number; body: { data?: T; error?: { code: string } }; cache: string | null };

async function request<T>(path: string, limited = false): Promise<Resp<T>> {
  const pending: Promise<unknown>[] = [];
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    PUBLIC_RATE_LIMITER: { limit: async () => ({ success: !limited }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/public/businesses${path}`, {}, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.allSettled(pending);
  return { status: res.status, body: (await res.json()) as never, cache: res.headers.get('cache-control') };
}
const list = (query = '', limited = false) => request<{ businesses: Card[]; categories: unknown[] }>(query, limited);

describe.skipIf(!databaseUrl)('public business directory (integration)', () => {
  let admin: Client;
  let repos: ReturnType<typeof createRepositories>;
  let service: BusinessProfileService;
  let ownerUser: string;
  let reviewer: string;
  const tag = [...randomUUID().replace(/-/g, '')].slice(0, 8).map((c) => 'ghijklmnop'[parseInt(c, 16) % 10]).join(''); // letters only: digit runs trip the profile phone-number rule
  const ids: Record<string, string> = {};
  const handles: Record<string, string> = {};
  const name = (key: string) => `Dir ${tag} ${key}`;
  const owner = (): ProfileActor => ({ userId: ownerUser, role: 'business' });
  const mod = (): ProfileActor => ({ userId: reviewer, role: 'platform_admin' });
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows as T[];

  async function mk(key: string, opts: { qr?: boolean; publish?: boolean; display?: string } = {}) {
    const categoryId = (await q<{ id: string }>('SELECT id FROM business_categories LIMIT 1'))[0]!.id;
    const b = await repos.businesses.create({ name: name(key), slug: `dir-${tag}-${key}` });
    ids[key] = b.id;
    await q('UPDATE businesses SET category_id = $2 WHERE id = $1', [b.id, categoryId]);
    const branch = await repos.branches.create({ businessId: b.id, name: 'Main', slug: `dir-${tag}-${key}-b` });
    if (opts.qr !== false) await repos.qrCodes.create({ businessId: b.id, branchId: branch.id });
    if (opts.publish === false) return;
    const draft = await service.saveDraft(b.id, owner(), {
      websiteUrl: 'https://example.test/' + key,
      translations: [{ locale: 'en', displayName: opts.display ?? name(key), summary: 'Short summary', description: 'A published description.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const submitted = await service.submit(b.id, owner(), draft.revisionId!);
    await service.approve(submitted.revisionId!, mod(), submitted.digest);
    handles[key] = (await q<{ profile_handle: string }>('SELECT profile_handle FROM business_public_profiles WHERE business_id = $1', [b.id]))[0]!.profile_handle;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    repos = createRepositories(buildDb(admin));
    service = new BusinessProfileService(buildDb(admin));
    const user = async (label: string) =>
      (await q<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status) VALUES($1,$2,$3,$4) RETURNING id', [`dir-${label}-${tag}@example.test`, 'unused', label, 'active']))[0]!.id;
    ownerUser = await user('owner');
    reviewer = await user('reviewer');
    await mk('listed');
    await mk('another');
    await mk('noqr', { qr: false });
    await mk('optedout', { publish: false });
    await mk('withdrawn');
    await mk('suspendedprofile');
    await mk('suspendedbiz');
    await mk('deleted');
    await mk('percent', { display: `Dir ${tag} 100% Fresh` });
    await service.withdraw(ids.withdrawn!, owner());
    await service.suspend(ids.suspendedprofile!, mod(), 'OTHER');
    await q(`UPDATE businesses SET status = 'suspended' WHERE id = $1`, [ids.suspendedbiz]);
    await q(`UPDATE businesses SET is_deleted = true WHERE id = $1`, [ids.deleted]);
  });

  afterAll(async () => {
    for (const id of Object.values(ids)) await q(`UPDATE businesses SET is_deleted = true WHERE id = $1`, [id]);
    await admin.end();
  });

  it('lists only opted-in, published profiles of active, non-deleted businesses (no profile = no discovery, even with a QR code)', async () => {
    const r = await list(`?q=${encodeURIComponent(`Dir ${tag}`)}`);
    expect(r.status).toBe(200);
    expect(r.cache).toContain('max-age=60');
    const names = r.body.data!.businesses.map((b) => b.name);
    expect(names).toEqual([name('another'), `Dir ${tag} 100% Fresh`, name('listed'), name('noqr')].sort((a, b) => a.localeCompare(b)));
    for (const hidden of ['optedout', 'withdrawn', 'suspendedprofile', 'suspendedbiz', 'deleted']) expect(names).not.toContain(name(hidden));
  });

  it('a card carries the public fields only; the join action reflects an active QR code; nothing private or internal leaks', async () => {
    const r = await list(`?q=${encodeURIComponent(name('listed'))}`);
    const card = r.body.data!.businesses[0]!;
    expect(Object.keys(card).sort()).toEqual(['category', 'city', 'countryCode', 'handle', 'joinable', 'logoKey', 'name', 'summary', 'verified']);
    expect(card).toMatchObject({ city: 'London', countryCode: 'GB', summary: 'Short summary', joinable: true, handle: handles.listed });
    expect(card.category).not.toBeNull();
    expect((await list(`?q=${encodeURIComponent(name('noqr'))}`)).body.data!.businesses[0]!.joinable).toBe(false);
    const text = JSON.stringify(r.body);
    for (const id of Object.values(ids)) expect(text).not.toContain(id);
    expect(text).not.toContain(`dir-${tag}`); // no slug
  });

  it('OD-33: the verified badge follows the platform verification state exactly, and disappears the moment verification is lost', async () => {
    const find = async () => (await list(`?q=${encodeURIComponent(name('listed'))}`)).body.data!.businesses[0]!;
    const detail = async () => (await request<{ verification: { status: string } | null }>(`/${handles.listed}`)).body.data!.verification;
    expect((await find()).verified).toBe(false);
    expect(await detail()).toBeNull(); // nothing verifies itself and nothing is inferred
    await q('INSERT INTO business_verifications(business_id) VALUES ($1) ON CONFLICT DO NOTHING', [ids.listed]);
    for (const st of ['pending', 'under_review', 'verified']) {
      await q(`UPDATE business_verifications SET state=$2, version=version+1, verified_at = CASE WHEN $2='verified' THEN now() END, expires_at = CASE WHEN $2='verified' THEN now() + interval '300 days' END WHERE business_id=$1`, [ids.listed, st]);
    }
    expect((await find()).verified).toBe(true);
    expect(await detail()).toMatchObject({ status: 'verified' });
    await q(`UPDATE business_verifications SET expires_at = now() - interval '1 day' WHERE business_id=$1`, [ids.listed]);
    expect((await find()).verified).toBe(false); // an expired verification is not shown even before the sweep records it
    await q(`UPDATE business_verifications SET expires_at = now() + interval '30 days' WHERE business_id=$1`, [ids.listed]);
    expect((await find()).verified).toBe(true);
    await q(`UPDATE business_verifications SET state='restricted', version=version+1, verified_at=NULL, expires_at=NULL WHERE business_id=$1`, [ids.listed]);
    expect((await find()).verified).toBe(false);
    expect(await detail()).toBeNull();
    const r = await list(`?q=${encodeURIComponent(name('listed'))}`);
    expect(r.body.data!.businesses).toHaveLength(1); // a restricted business stays in the directory: visibility is independent of verification
  });

  it('the detail route returns the published profile by its opaque handle and 404s for everything not published', async () => {
    const r = await request<Record<string, unknown>>(`/${handles.listed}`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ name: name('listed'), description: 'A published description.', websiteUrl: 'https://example.test/listed', locale: 'en' });
    expect((r.body.data as { locations: unknown[] }).locations).toEqual([
      { kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London', region: null, streetAddress: null },
    ]);
    for (const hidden of ['withdrawn', 'suspendedprofile', 'suspendedbiz', 'deleted']) {
      expect((await request(`/${handles[hidden]}`)).status).toBe(404);
    }
    expect((await request('/not-a-handle')).status).toBe(404);
    expect((await request(`/${'A'.repeat(22)}`)).status).toBe(404);
  });

  it('withdrawing removes the profile and re-publishing restores it without a new review', async () => {
    await service.withdraw(ids.another!, owner());
    expect((await request(`/${handles.another}`)).status).toBe(404);
    await service.republish(ids.another!, owner());
    expect((await request(`/${handles.another}`)).status).toBe(200);
  });

  it('search is case- and accent-insensitive and treats % literally; the list is rate limited and capped at 100', async () => {
    expect((await list(`?q=${encodeURIComponent(`dir ${tag} LISTED`)}`)).body.data!.businesses.map((b) => b.name)).toEqual([name('listed')]);
    expect((await list(`?q=${encodeURIComponent(`${tag} 100%`)}`)).body.data!.businesses.map((b) => b.name)).toEqual([`Dir ${tag} 100% Fresh`]);
    const limited = await list('', true);
    expect(limited.status).toBe(429);
    expect(limited.body.error?.code).toBe('RATE_LIMITED');
    expect((await list()).body.data!.businesses.length).toBeLessThanOrEqual(100);
  });
});
