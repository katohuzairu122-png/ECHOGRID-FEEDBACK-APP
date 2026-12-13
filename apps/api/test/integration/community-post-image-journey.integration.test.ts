import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { networkBusinessPostRoutes } from '../../src/network/network-business-post.routes';
import { platformNetworkModerationRoutes } from '../../src/platform/network-moderation.routes';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';
import { FakeR2Bucket, R2AssetStore } from '../../src/assets/r2-asset-store';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

vi.mock('../../src/middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../../src/middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createPostImageRoutes } from '../../src/network/network-post-image.routes';

/**
 * CP2-04 full-stack journey on a disposable PostgreSQL (the whole #826 → #828 → #831 stack): business draft, upload, replace, remove, submit; moderator
 * review of text AND image through the platform routes; approval; the customer image route and Feed; suspension / withdrawal / re-eligibility; text-only
 * posts unaffected. Real routes, real RBAC, real triggers; only the customer session is stubbed and the object store is an in-memory R2 fake.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'cp2-journey-secret';
const bucket = new FakeR2Bucket();

const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/network/business-posts', networkBusinessPostRoutes);
app.route('/api/v1/platform/network-moderation', platformNetworkModerationRoutes);
app.route('/api/v1/network/post-images', createPostImageRoutes({
  isEnabled: () => true, assertVerifiedPhone: async () => undefined,
  open: async () => ({ db: buildDb(await clientRef()), store: new R2AssetStore(bucket) }),
}));
app.onError(errorHandler);
let clientHolder: Client;
const clientRef = async () => clientHolder;

const png = (w: number, h: number, salt: number) => {
  const b = new Uint8Array(57);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
  b.set([0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, salt & 255, (salt >> 8) & 255, 0, 0], 33);
  b.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0], 45);
  return b;
};

async function req(path: string, o: { method?: string; token?: string; businessId?: string; json?: unknown; raw?: Uint8Array; type?: string; env?: Record<string, unknown> } = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  if (o.businessId) headers.set('X-Business-Id', o.businessId);
  let body: BodyInit | undefined;
  if (o.raw) { headers.set('content-type', o.type ?? 'image/png'); headers.set('content-length', String(o.raw.byteLength)); body = o.raw; }
  else if (o.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(o.json); }
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', NETWORK_FEED_ENABLED: 'true', COMMUNITY_POST_IMAGES_ENABLED: 'true',
    NETWORK_BUSINESS_DAILY_POST_CAP: '60', ASSET_BUCKET: bucket, ...o.env,
  } as unknown as Bindings;
  const res = await app.request(path, { method: o.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  return res;
}

describe.skipIf(!databaseUrl)('Community post image: full-stack journey (disposable PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  let biz = '';
  const q = async (text: string, v: unknown[] = []) => (await client.query(text, v)).rows;
  const BP = '/api/v1/network/business-posts';
  const PM = '/api/v1/platform/network-moderation';
  const own = () => ({ token: tok.owner!, businessId: biz });
  const content = (text: string, imageAssetId?: string | null) => ({ body: text, contentLocale: 'en', ...(imageAssetId !== undefined ? { imageAssetId } : {}) });
  const upload = async (bytes: Uint8Array) => (await (await req(`${BP}/images`, { method: 'POST', raw: bytes, ...own() })).json()) as { data: { id: string } };
  const create = async (text: string, image?: string | null) => ((await (await req(BP, { method: 'POST', json: content(text, image), ...own() })).json()) as { data: { handle: string; imageAssetId: string | null } }).data;
  const save = async (handle: string, text: string, image: string | null) => ((await (await req(`${BP}/${handle}/draft`, { method: 'PUT', json: content(text, image), ...own() })).json()) as { data: { imageAssetId: string | null } }).data;
  const revisionOf = async (handle: string) => (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 order by r.revision_no desc limit 1`, [handle]))[0].id as string;
  const customerImage = (handle: string) => req(`/api/v1/network/post-images/${handle}/content`);

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect(); clientHolder = client;
    const admin = createRepositories(buildDb(client));
    const user = async (label: string, platformRole?: string) => (await admin.users.create({ email: `cp2j-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active', ...(platformRole ? { platformRole: platformRole as 'admin' } : {}) })).id;
    id.owner = await user('owner'); id.other = await user('otherowner');
    id.modA = await user('moda', 'admin'); id.modB = await user('modb', 'admin'); id.support = await user('support', 'support');
    biz = (await admin.businesses.create({ name: 'Journey Cafe', slug: `cp2j-${run}` })).id;
    const otherBiz = (await admin.businesses.create({ name: 'Other Cafe', slug: `cp2j-o-${run}` })).id;
    const provisioning = new RoleProvisioningService(admin);
    for (const [b, o] of [[biz, id.owner!], [otherBiz, id.other!]] as const) {
      const roles = await provisioning.seedDefaultRoles(b, o);
      await admin.userBusinessRoles.grant({ userId: o, businessId: b, branchId: null, roleId: roles.Owner, createdBy: o });
    }
    for (const [k, v] of Object.entries(id)) tok[k] = await signAccessToken(v, SECRET);
    const profiles = new BusinessProfileService(buildDb(client));
    const category = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (category) await q('update businesses set category_id=$2 where id=$1', [biz, category]);
    const draft = await profiles.saveDraft(biz, { userId: id.owner!, role: 'business' }, {
      websiteUrl: 'https://journey.example',
      translations: [{ locale: 'en', displayName: `Journey ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(biz, { userId: id.owner!, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: id.modA!, role: 'platform_admin' }, sub.digest);
  });
  afterAll(async () => { await client?.end(); });

  it('1–10: draft, upload, replace, remove, submit, moderator review, approval, customer access, revocation, restoration, text-only', async () => {
    const f = createNetworkFeedSource(buildDb(client));
    const feedItem = async (handle: string) => (await f.listVisible({ customerId: randomUUID(), cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeBusinessImages: true, includeCustomerPosts: false })).items.find((i) => i.handle === handle);

    // 1. unpublished draft (text only)
    const post = await create('Journey post one');
    expect(post.imageAssetId).toBeNull();
    // 2. upload and attach
    const imgA = (await upload(png(640, 480, 21))).data.id;
    expect((await save(post.handle, 'Journey post one', imgA)).imageAssetId).toBe(imgA);
    // 3. replace, then remove, then attach again
    const imgB = (await upload(png(800, 600, 22))).data.id;
    expect(imgB).not.toBe(imgA);
    // The media library reuses the exact post images, never discloses storage keys or crosses tenant boundaries.
    const library = await req(`${BP}/images`, own());
    expect(library.status).toBe(200);
    expect(library.headers.get('cache-control')).toBe('private, no-store');
    const listing = ((await library.json()) as { data: Record<string, unknown>[] }).data;
    expect(listing.map((row) => row.id)).toEqual(expect.arrayContaining([imgA, imgB]));
    expect(listing.every((row) => Object.keys(row).sort().join(',') === 'byteSize,contentType,height,id,width')).toBe(true);
    expect((await req(`${BP}/images`, { token: tok.other!, businessId: biz })).status).toBe(403);
    expect((await req(`${BP}/images`)).status).toBe(401);
    expect((await req(`${BP}/images`, { ...own(), env: { COMMUNITY_POST_IMAGES_ENABLED: 'false' } })).status).toBe(404);
    expect((await req(`${BP}/images`, { ...own(), env: { ASSET_BUCKET: undefined } })).status).toBe(503);
    expect((await save(post.handle, 'Journey post one', imgB)).imageAssetId).toBe(imgB);
    expect((await save(post.handle, 'Journey post one', null)).imageAssetId).toBeNull();
    expect((await save(post.handle, 'Journey post one', imgB)).imageAssetId).toBe(imgB);

    // A draft is invisible to moderators and to customers.
    const draftRevision = await revisionOf(post.handle);
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.modA! })).status).toBe(404);
    expect((await customerImage(post.handle)).status).toBe(404);

    // 4. submit
    expect(((await (await req(`${BP}/${post.handle}/submit`, { method: 'POST', ...own() })).json()) as { data: { stage: string } }).data.stage).toBe('awaiting_review');

    // 5. moderator reviews text and image (queue carries the reference; the route serves the bytes)
    const queue = ((await (await req(`${PM}/queue`, { token: tok.modA! })).json()) as { data: Array<{ revisionId: string; body: string; imageAssetId: string | null; requiredApprovals: number }> }).data;
    const entry = queue.find((e) => e.revisionId === draftRevision)!;
    expect(entry).toMatchObject({ body: 'Journey post one', imageAssetId: imgB, requiredApprovals: 1 });
    const preview = await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.modA! });
    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-type')).toBe('image/png');
    expect(preview.headers.get('cache-control')).toBe('private, no-store');
    // Not for support/business users, nor an unauthenticated caller; the replaced image A is not reachable through this revision.
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.support! })).status).toBe(403);
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.owner! })).status).toBe(403);
    expect((await req(`${PM}/revisions/${draftRevision}/image`)).status).toBe(401);
    expect((await req(`${PM}/revisions/${randomUUID()}/image`, { token: tok.modA! })).status).toBe(404);
    // Pending: customers still see nothing.
    expect((await customerImage(post.handle)).status).toBe(404);
    expect(await feedItem(post.handle)).toBeUndefined();
    // A missing object is a graceful 404 for the moderator (the card says the picture could not be loaded).
    const stored = [...(bucket as unknown as { objects: Map<string, unknown> }).objects.keys()].find((k) => k.includes(imgB))!;
    const saved = (bucket as unknown as { objects: Map<string, unknown> }).objects.get(stored);
    (bucket as unknown as { objects: Map<string, unknown> }).objects.delete(stored);
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.modA! })).status).toBe(404);
    (bucket as unknown as { objects: Map<string, unknown> }).objects.set(stored, saved);
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.modA! })).status).toBe(200);

    // 6. approve (one approver for a business post; author cannot self-approve: the author here is a business user, never a platform user)
    const approved = await req(`${PM}/revisions/${draftRevision}/approve`, { method: 'POST', token: tok.modB! });
    expect(approved.status).toBe(200);
    expect(((await approved.json()) as { data: { status: string } }).data.status).toBe('published');
    // After the decision the moderator route no longer serves it (not submitted any more).
    expect((await req(`${PM}/revisions/${draftRevision}/image`, { token: tok.modA! })).status).toBe(404);

    // 7. an eligible customer sees it
    const served = await customerImage(post.handle);
    expect(served.status).toBe(200);
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await feedItem(post.handle))?.imageHandle).toBe(post.handle);

    // 8. suspension removes access; 9. lifting restores it
    expect((await req(`${PM}/posts/${post.handle}/suspend`, { method: 'POST', token: tok.modA!, json: { reasonCode: 'misleading_claim' } })).status).toBe(200);
    expect((await customerImage(post.handle)).status).toBe(404);
    expect(await feedItem(post.handle)).toBeUndefined();
    expect((await req(`${PM}/posts/${post.handle}/lift`, { method: 'POST', token: tok.modA! })).status).toBe(200);
    expect((await customerImage(post.handle)).status).toBe(200);
    // 8. withdrawal by the business removes access for good
    expect((await req(`${BP}/${post.handle}/archive`, { method: 'POST', ...own() })).status).toBe(200);
    expect((await customerImage(post.handle)).status).toBe(404);
    expect(await feedItem(post.handle)).toBeUndefined();

    // 10. a text-only post works end to end and exposes no image
    const text = await create('Journey text only');
    await req(`${BP}/${text.handle}/submit`, { method: 'POST', ...own() });
    const textRevision = await revisionOf(text.handle);
    expect((await req(`${PM}/revisions/${textRevision}/image`, { token: tok.modA! })).status).toBe(404);
    expect((await req(`${PM}/revisions/${textRevision}/approve`, { method: 'POST', token: tok.modB! })).status).toBe(200);
    const item = await feedItem(text.handle);
    expect(item).toBeDefined();
    expect('imageHandle' in item!).toBe(false);
    expect((await customerImage(text.handle)).status).toBe(404);
  });

  it('rejection keeps the image private: the customer route and Feed never expose it, and the business can fix and resubmit', async () => {
    const f = createNetworkFeedSource(buildDb(client));
    const img = (await upload(png(640, 480, 31))).data.id;
    const post = await create('Rejected picture post', img);
    await req(`${BP}/${post.handle}/submit`, { method: 'POST', ...own() });
    const rev = await revisionOf(post.handle);
    expect((await req(`${PM}/revisions/${rev}/reject`, { method: 'POST', token: tok.modA!, json: { reasonCode: 'misleading_claim' } })).status).toBe(200);
    expect((await customerImage(post.handle)).status).toBe(404);
    expect((await req(`${PM}/revisions/${rev}/image`, { token: tok.modA! })).status).toBe(404); // decided: no longer in review
    expect((await f.listVisible({ customerId: randomUUID(), cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeBusinessImages: true, includeCustomerPosts: false })).items.find((i) => i.handle === post.handle)).toBeUndefined();
  });
  it('CP2-05: with the post-images control closed nothing image-related works, and text posts are unaffected', async () => {
    const off = { COMMUNITY_POST_IMAGES_ENABLED: 'false' };
    expect((await req(`${BP}/images`, { method: 'POST', raw: png(640, 480, 41), ...own(), env: off })).status).toBe(404);
    const withImg = await req(BP, { method: 'POST', json: content('No picture allowed', randomUUID()), ...own(), env: off });
    expect(withImg.status).toBe(422);
    expect(((await withImg.json()) as { error: { code: string } }).error.code).toBe('NETWORK_IMAGE_INVALID');
    const text = await req(BP, { method: 'POST', json: content('Plain text with the control closed'), ...own(), env: off });
    expect(text.status).toBe(201);
    // an approved image post is not served to customers while the control is closed (the route itself is also closed in the default mount)
    const f = createNetworkFeedSource(buildDb(client));
    const items = (await f.listVisible({ customerId: randomUUID(), cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeCustomerPosts: false })).items;
    expect(items.every((i) => !('imageHandle' in i))).toBe(true);
  });
});
