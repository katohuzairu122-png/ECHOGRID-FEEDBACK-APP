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
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { appDbOf } from '../helpers/runtime-db';

/**
 * A11 public profile completion through the REAL service, route and PostgreSQL: logo/cover registry references, hours, social links, published contact
 * and the published loyalty programme. Public data restrictions: only approved content of an opted-in business, nothing private, fallbacks when an
 * image is missing, and withdrawal removes everything.
 */
const databaseUrl = process.env.DATABASE_URL;
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/public/businesses', publicBusinessDirectoryRoutes);
app.onError(errorHandler);

async function get<T>(path: string): Promise<{ status: number; data?: T }> {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, PUBLIC_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1/public/businesses${path}`, {}, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.allSettled(pending);
  const body = (await res.json()) as { data?: T };
  return { status: res.status, ...(body.data ? { data: body.data } : {}) };
}

describe.skipIf(!databaseUrl)('public business profile presentation (integration)', () => {
  let admin: Client;
  let repos: ReturnType<typeof createRepositories>;
  let service: BusinessProfileService;
  let programmes: LoyaltyProgramService;
  let ownerUser: string;
  let reviewer: string;
  let businessId: string;
  let otherBusinessId: string;
  let handle: string;
  const tag = [...randomUUID().replace(/-/g, '')].slice(0, 8).map((c) => 'ghijklmnop'[parseInt(c, 16) % 10]).join('');
  const owner = (): ProfileActor => ({ userId: ownerUser, role: 'business' });
  const mod = (): ProfileActor => ({ userId: reviewer, role: 'platform_admin' });
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows as T[];
  const content = (presentation?: Record<string, unknown>) => ({
    websiteUrl: 'https://example.test/pres',
    translations: [{ locale: 'en', displayName: `Pres ${tag}`, summary: 'Short summary', description: 'A published description.' }],
    locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    ...(presentation ? { presentation } : {}),
  });
  async function asset(forBusiness: string, kind: string, status = 'ready') {
    const hash = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    return (await q<{ id: string }>(
      `INSERT INTO business_assets(business_id, kind, storage_key, content_type, byte_size, sha256, width, height, status, ready_at)
       VALUES($1,$2,$3,'image/png',1000,$4,800,400,$5,$6) RETURNING id`,
      [forBusiness, kind, `synthetic/${hash}`, hash, status, status === 'ready' ? new Date() : null],
    ))[0]!.id;
  }
  async function newBusiness(key: string) {
    const categoryId = (await q<{ id: string }>('SELECT id FROM business_categories LIMIT 1'))[0]!.id;
    const b = await repos.businesses.create({ name: `Pres ${tag} ${key}`, slug: `pres-${tag}-${key}` });
    await q('UPDATE businesses SET category_id = $2 WHERE id = $1', [b.id, categoryId]);
    const branch = await repos.branches.create({ businessId: b.id, name: 'Main', slug: `pres-${tag}-${key}-b` });
    await repos.qrCodes.create({ businessId: b.id, branchId: branch.id });
    return b.id;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    repos = createRepositories(buildDb(admin));
    service = new BusinessProfileService(buildDb(admin));
    programmes = new LoyaltyProgramService(appDbOf(buildDb(admin)));
    const user = async (label: string) =>
      (await q<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status) VALUES($1,$2,$3,$4) RETURNING id', [`pres-${label}-${tag}@example.test`, 'unused', label, 'active']))[0]!.id;
    ownerUser = await user('owner');
    reviewer = await user('reviewer');
    businessId = await newBusiness('main');
    otherBusinessId = await newBusiness('other');
  });
  afterAll(async () => {
    await admin.end();
  });

  it('refuses an image that is not ready, not this business\'s, or the wrong kind', async () => {
    const pending = await asset(businessId, 'profile_logo', 'pending');
    const foreign = await asset(otherBusinessId, 'profile_logo');
    const wrongKind = await asset(businessId, 'card_logo');
    for (const logoAssetId of [pending, foreign, wrongKind, randomUUID()]) {
      await expect(service.saveDraft(businessId, owner(), content({ logoAssetId }))).rejects.toMatchObject({
        code: 'PROFILE_VALIDATION_FAILED', details: { details: [{ field: 'presentation.logo_asset_id', rule: 'asset_unavailable' }] },
      });
    }
  });

  it('publishes through the existing review: presentation is digest-bound and frozen once submitted', async () => {
    const logo = await asset(businessId, 'profile_logo');
    const cover = await asset(businessId, 'profile_cover');
    const draft = await service.saveDraft(businessId, owner(), content({
      logoAssetId: logo, coverAssetId: cover,
      hours: [{ day: 'mon', intervals: [{ open: '09:00', close: '17:00' }] }, { day: 'sun', closed: true }],
      social: [{ platform: 'instagram', url: 'https://instagram.com/presblue' }],
      contact: { email: 'hello@pres.example', phone: '+441134960000' },
    }));
    const submitted = await service.submit(businessId, owner(), draft.revisionId!);
    await expect(q('UPDATE business_profile_revision_presentation SET contact_email = $2 WHERE revision_id = $1', [draft.revisionId, 'x@y.example'])).rejects.toThrow(/frozen/);
    await expect(q('DELETE FROM business_profile_revision_presentation WHERE revision_id = $1', [draft.revisionId])).rejects.toThrow(/frozen/);
    await service.approve(submitted.revisionId!, mod(), submitted.digest);
    handle = (await q<{ profile_handle: string }>('SELECT profile_handle FROM business_public_profiles WHERE business_id = $1', [businessId]))[0]!.profile_handle;
    const res = await get<Record<string, unknown>>(`/${handle}`);
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({
      logoAssetId: logo, coverAssetId: cover, verification: null, programme: null,
      hours: [{ day: 'mon', closed: false, intervals: [{ open: '09:00', close: '17:00' }] }, { day: 'sun', closed: true, intervals: [] }],
      social: [{ platform: 'instagram', url: 'https://instagram.com/presblue' }],
      contact: { email: 'hello@pres.example', phone: '+441134960000' },
    });
  });

  it('exposes no private field, and the directory list carries no contact or hours', async () => {
    const detail = (await get<Record<string, unknown>>(`/${handle}`)).data!;
    expect(Object.keys(detail).sort()).toEqual([
      'category', 'city', 'contact', 'countryCode', 'coverAssetId', 'description', 'handle', 'hours', 'joinable', 'locale', 'locations', 'logoAssetId', 'logoKey',
      'name', 'programme', 'publishedAt', 'social', 'summary', 'verification', 'verified', 'websiteUrl', 'brandColorKey',
    ].sort());
    const json = JSON.stringify(detail);
    expect(json).not.toContain(businessId);
    const list = (await get<{ businesses: Record<string, unknown>[] }>(`?q=${tag}`)).data!.businesses;
    const card = list.find((b) => b.handle === handle)!;
    expect(card).toBeDefined();
    for (const key of ['contact', 'hours', 'social', 'programme', 'logoAssetId', 'coverAssetId']) expect(card).not.toHaveProperty(key);
  });

  it('shows the active programme only when the business chose to publish it, with no customer data', async () => {
    await q(`INSERT INTO user_business_roles(user_id, business_id, role_id) SELECT $1, $2, id FROM roles WHERE name = 'Owner' AND is_system LIMIT 1`, [ownerUser, businessId]);
    const rewardId = (await repos.loyaltyRewards.create({ businessId, name: 'Free coffee', type: 'free_item', status: 'active', createdBy: ownerUser } as never)).id;
    const draft = await programmes.createDraft(businessId, ownerUser, { type: 'LP-01', config: { stampThreshold: 5, rewardId, stampExpiryDays: 30, resetPolicy: 'on_completion' } });
    await programmes.validate(businessId, ownerUser, draft.id);
    await programmes.activate(businessId, ownerUser, draft.id);
    // Not published yet: an active programme alone is never shown.
    expect((await get<{ programme: unknown }>(`/${handle}`)).data!.programme).toBeNull();
    const next = await service.saveDraft(businessId, owner(), content({ hours: [], publishProgramme: true }));
    const submitted = await service.submit(businessId, owner(), next.revisionId!);
    await service.approve(submitted.revisionId!, mod(), submitted.digest);
    const detail = (await get<{ programme: { type: string; view: { kind: string; stamps: number; threshold: number }; rewardNames: Record<string, string>; look: unknown } }>(`/${handle}`)).data!;
    expect(detail.programme).toMatchObject({ type: 'LP-01', view: { kind: 'stamps', stamps: 0, threshold: 5 }, rewardNames: { [rewardId]: 'Free coffee' }, look: null });
    expect(JSON.stringify(detail.programme)).not.toMatch(/customer|account|balance|qr/i);
  });

  it('falls back (no image) when a published image is later removed', async () => {
    const logo = await asset(businessId, 'profile_logo');
    const draft = await service.saveDraft(businessId, owner(), content({ logoAssetId: logo }));
    const submitted = await service.submit(businessId, owner(), draft.revisionId!);
    await service.approve(submitted.revisionId!, mod(), submitted.digest);
    expect((await get<{ logoAssetId: string | null }>(`/${handle}`)).data!.logoAssetId).toBe(logo);
    await q(`UPDATE business_assets SET status = 'removed', removed_at = now() WHERE id = $1`, [logo]);
    const after = (await get<{ logoAssetId: string | null; name: string }>(`/${handle}`)).data!;
    expect(after.logoAssetId).toBeNull();
    expect(after.name).toContain(`Pres ${tag}`);
  });

  it('withdrawal removes the whole profile', async () => {
    await service.withdraw(businessId, owner());
    expect((await get(`/${handle}`)).status).toBe(404);
  });
});
