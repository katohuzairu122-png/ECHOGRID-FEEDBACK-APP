import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { publicBusinessDirectoryRoutes } from '../../src/public/business-directory.routes';

/**
 * BP-02 public directory against real PostgreSQL, through the real public routes: name search, category and place filters, the places facet,
 * and that unpublished, withdrawn, suspended and draft-only businesses are NEVER discoverable. Synthetic data only; loopback database only.
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/public/businesses', publicBusinessDirectoryRoutes);
app.onError(errorHandler);
const tag = randomUUID().replace(/-/g, '').slice(0, 8).replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!); // letters only: digit-heavy suffixes read as phone numbers to the profile contact-pattern rule

type Card = { handle: string; name: string; city: string | null; countryCode: string | null; [k: string]: unknown };
async function get(path: string): Promise<{ status: number; data?: { businesses: Card[]; categories: unknown[]; places: { countryCode: string; cities: string[] }[] } & Record<string, unknown> }> {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, PUBLIC_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1/public/businesses${path}`, {}, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.all(pending);
  const text = await res.text();
  let body: { data?: never } = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* not json */ }
  return { status: res.status, ...(body as object) };
}

describe.skipIf(!databaseUrl)('BP-02 public business directory (real PostgreSQL)', () => {
  let client: Client; let reviewer: string;
  const biz: Record<string, { id: string; owner: string }> = {};
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const db = buildDb(client); const repos = createRepositories(db); const profiles = new BusinessProfileService(db);
    const provisioning = new RoleProvisioningService(repos);
    const user = async (label: string, role: string | null) => {
      const u = await repos.users.create({ email: `bp02-${label}-${tag}@example.test`, fullName: label, passwordHash: 'x', status: 'active' });
      await q('update users set email_verified_at=now(), platform_role=$2 where id=$1', [u.id, role]); return u.id;
    };
    reviewer = await user('reviewer', 'admin');
    const cats = await q('select id, key from business_categories order by key limit 2');
    const make = async (key: string, name: string, city: string, country: string, category: string | null, publish: boolean) => {
      const owner = await user(`owner-${key}`, null);
      const b = await repos.businesses.create({ name, slug: `bp02-${key}-${tag}` });
      const roles = await provisioning.seedDefaultRoles(b.id, owner);
      await repos.userBusinessRoles.grant({ userId: owner, businessId: b.id, branchId: null, roleId: roles.Owner, createdBy: owner });
      if (category) await q('update businesses set category_id=$2 where id=$1', [b.id, category]);
      const actor = { userId: owner, role: 'business' as const };
      const draft = await profiles.saveDraft(b.id, actor, {
        websiteUrl: null,
        translations: [{ locale: 'en', displayName: name, summary: 'Coffee and pastries', description: 'Fresh daily.' }],
        locations: [{ kind: 'place', label: 'Shop', countryCode: country, city }],
        presentation: { contact: { email: 'private-owner@example.test', phone: '+441234567890' } },
      });
      if (publish) {
        const sub = await profiles.submit(b.id, actor, draft.revisionId!);
        await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
      }
      biz[key] = { id: b.id, owner };
    };
    await make('london', `Zeta London Roasters ${tag}`, 'London', 'GB', cats[0]?.id ?? null, true);
    await make('kuwait', `Zeta Kuwait Bakery ${tag}`, 'Kuwait City', 'KW', cats[1]?.id ?? cats[0]?.id ?? null, true);
    await make('draft', `Zeta Draft Only ${tag}`, 'London', 'GB', cats[0]?.id ?? null, false);
    await make('withdrawn', `Zeta Withdrawn ${tag}`, 'London', 'GB', cats[0]?.id ?? null, true);
    await make('suspended', `Zeta Suspended ${tag}`, 'London', 'GB', cats[0]?.id ?? null, true);
    await profiles.withdraw(biz.withdrawn!.id, { userId: biz.withdrawn!.owner, role: 'business' });
    await profiles.suspend(biz.suspended!.id, { userId: reviewer, role: 'platform_admin' }, 'MISLEADING_CLAIM');
  });
  afterAll(async () => { await client?.end(); });

  const names = (r: { data?: { businesses: Card[] } }) => (r.data?.businesses ?? []).map((b) => b.name).filter((n) => n.includes(tag)).sort();

  it('lists exactly the published businesses and never draft, withdrawn or suspended ones', async () => {
    const r = await get(`?q=Zeta`);
    expect(r.status).toBe(200);
    expect(names(r)).toEqual([`Zeta Kuwait Bakery ${tag}`, `Zeta London Roasters ${tag}`]);
  });

  it('searches by business name, case- and accent-insensitively', async () => {
    expect(names(await get(`?q=${encodeURIComponent(`zéta kuwait`)}`))).toEqual([`Zeta Kuwait Bakery ${tag}`]);
    expect(names(await get(`?q=roasters`))).toEqual([`Zeta London Roasters ${tag}`]);
  });

  it('filters by country code and by city, and combines them', async () => {
    expect(names(await get(`?q=Zeta&country=KW`))).toEqual([`Zeta Kuwait Bakery ${tag}`]);
    expect(names(await get(`?q=Zeta&country=gb`))).toEqual([`Zeta London Roasters ${tag}`]);
    expect(names(await get(`?q=Zeta&city=${encodeURIComponent('kuwait')}`))).toEqual([`Zeta Kuwait Bakery ${tag}`]);
    expect(names(await get(`?q=Zeta&country=KW&city=London`))).toEqual([]);
    expect(names(await get(`?q=Zeta&country=ZZ`))).toEqual([]);
  });

  it('ignores a malformed country filter instead of failing, and bounds free text', async () => {
    const r = await get(`?q=Zeta&country=%27%3B--&city=${'x'.repeat(500)}`);
    expect(r.status).toBe(200);
  });

  it('filters by category key', async () => {
    const cat = (await q('select c.key from business_categories c join businesses b on b.category_id=c.id where b.id=$1', [biz.kuwait!.id]))[0]?.key as string;
    const list = names(await get(`?q=Zeta&category=${cat}`));
    expect(list).toContain(`Zeta Kuwait Bakery ${tag}`);
    expect(list).not.toContain(`Zeta Draft Only ${tag}`);
  });

  it('offers a places facet built only from published places', async () => {
    const r = await get(`?q=Zeta`);
    const places = r.data?.places ?? [];
    expect(places.find((p) => p.countryCode === 'KW')?.cities).toContain('Kuwait City');
    expect(places.find((p) => p.countryCode === 'GB')?.cities).toContain('London');
  });

  it('never exposes private fields, ids or contact details in the list', async () => {
    const r = await get(`?q=Zeta`);
    const raw = JSON.stringify(r.data);
    for (const forbidden of ['private-owner@example.test', '+441234567890', 'businessId', 'business_id', 'ownerId', 'passwordHash']) expect(raw).not.toContain(forbidden);
    for (const id of Object.values(biz)) expect(raw).not.toContain(id.id);
  });

  it('returns 404 for the detail of a draft, withdrawn or suspended business (no existence leak)', async () => {
    for (const key of ['draft', 'withdrawn', 'suspended']) {
      const handle = (await q('select profile_handle from business_public_profiles where business_id=$1', [biz[key]!.id]))[0]?.profile_handle as string | null;
      if (handle) expect((await get(`/${handle}`)).status).toBe(404);
    }
    expect((await get('/does-not-exist')).status).toBe(404);
  });

  it('shows the published detail with only the public fields', async () => {
    const handle = (await q('select profile_handle from business_public_profiles where business_id=$1', [biz.london!.id]))[0]?.profile_handle as string;
    const r = await get(`/${handle}`);
    expect(r.status).toBe(200);
    expect(r.data?.name).toBe(`Zeta London Roasters ${tag}`);
    expect(JSON.stringify(r.data)).not.toContain(biz.london!.id);
  });
});
