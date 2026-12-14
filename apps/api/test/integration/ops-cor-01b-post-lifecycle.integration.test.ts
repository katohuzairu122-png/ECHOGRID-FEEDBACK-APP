import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { NetworkPostService } from '../../src/network/network-post.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

/**
 * OPS-COR-01B against real PostgreSQL: Published / Draft / Archived lifecycle and the 24-hour editing period, through the real route.
 * The deadline is proven on the database clock by moving the ORIGINAL publication time back, never by waiting.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'ops-cor-01b-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/network/business-posts', networkBusinessPostRoutes);
app.onError(errorHandler);

type Post = { handle: string; body: string; stage: string; state: string; latestRevisionNo: number; latestStatus: string; publishedAt: string | null; editableUntil: string | null; editable: boolean; editRemainingSeconds: number; canArchive: boolean; canRestore: boolean };
async function call(c: { method?: string; path?: string; token?: string; businessId?: string; body?: unknown }) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json' });
  if (c.token) headers.set('Authorization', `Bearer ${c.token}`);
  if (c.businessId) headers.set('X-Business-Id', c.businessId);
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', NETWORK_BUSINESS_DAILY_POST_CAP: '60',
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/network/business-posts${c.path ?? ''}`,
    { method: c.method ?? 'GET', headers, ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  let json: { data?: unknown; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain */ }
  return { status: res.status, text, data: (json.data ?? {}) as Post, list: json.data as unknown as Post[] & { revisionNo: number; status: string }[], code: json.error?.code };
}

describe.skipIf(!databaseUrl)('post lifecycle and the 24-hour editing period (real HTTP, real PostgreSQL)', () => {
  let client: Client; let owner = ''; let mod1 = ''; let mod2 = ''; let biz = ''; let ownerTok = '';
  const run = randomUUID().slice(0, 8);
  const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  let moderation: NetworkPostService;
  const mine = () => ({ token: ownerTok, businessId: biz });
  const body = (text: string) => ({ body: text, contentLocale: 'en' });

  /** Creates a post and publishes it through the normal moderation route (one platform approver). */
  async function publishedPost(text: string): Promise<string> {
    const created = await call({ method: 'POST', body: body(text), ...mine() });
    expect(created.status, created.text).toBe(201);
    const handle = created.data.handle;
    expect((await call({ method: 'POST', path: `/${handle}/submit`, ...mine() })).status).toBe(200);
    const rev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [handle]))[0].id as string;
    await moderation.approve(rev, mod2);
    return handle;
  }
  async function approveLatest(handle: string) {
    const rev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [handle]))[0].id as string;
    await moderation.approve(rev, mod2);
  }
  const publishedAt = async (handle: string) => (await q('select published_at from network_posts where handle=$1', [handle]))[0].published_at as Date;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const admin = createRepositories(buildDb(client));
    const user = async (label: string) => (await admin.users.create({ email: `oc1b-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active' })).id;
    owner = await user('owner'); mod1 = await user('mod1'); mod2 = await user('mod2');
    biz = (await admin.businesses.create({ name: 'Lifecycle', slug: `oc1b-${run}` })).id;
    const roles = await new RoleProvisioningService(admin).seedDefaultRoles(biz, owner);
    await admin.userBusinessRoles.grant({ userId: owner, businessId: biz, branchId: null, roleId: roles.Owner, createdBy: owner });
    ownerTok = await signAccessToken(owner, SECRET);
    const profiles = new BusinessProfileService(buildDb(client));
    const category = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (category) await q('update businesses set category_id=$2 where id=$1', [biz, category]);
    const draft = await profiles.saveDraft(biz, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example',
      translations: [{ locale: 'en', displayName: `Cafe ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(biz, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: mod1, role: 'platform_admin' }, sub.digest);
    moderation = new NetworkPostService(buildDb(client));
  });
  afterAll(async () => { await client?.end(); });

  it('a published post reports its deadline (original publication + 24 h) and an edit does NOT restart the countdown', async () => {
    const handle = await publishedPost('First version of the post.');
    const first = await call({ path: `/${handle}`, ...mine() });
    expect(first.data).toMatchObject({ stage: 'live', editable: true, canArchive: true, canRestore: false });
    const original = new Date(first.data.publishedAt!).getTime();
    expect(new Date(first.data.editableUntil!).getTime() - original).toBe(24 * 3600 * 1000);
    expect(first.data.editRemainingSeconds).toBeGreaterThan(24 * 3600 - 120);

    // Edit within the window: a new revision, re-submitted and re-approved by a platform approver (moderation re-applies).
    expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Second version, edited.'), ...mine() })).status).toBe(200);
    expect((await call({ method: 'POST', path: `/${handle}/submit`, ...mine() })).status).toBe(200);
    await approveLatest(handle);
    const after = await call({ path: `/${handle}`, ...mine() });
    expect(after.data).toMatchObject({ stage: 'live', latestRevisionNo: 2, body: 'Second version, edited.' });
    expect(new Date(after.data.publishedAt!).getTime()).toBe(original);          // original publication timestamp preserved
    expect(after.data.editableUntil).toBe(first.data.editableUntil);             // the deadline did not move
  });

  it('keeps the full revision history for the owner', async () => {
    const handle = await publishedPost('History v1.');
    await call({ method: 'PUT', path: `/${handle}/draft`, body: body('History v2.'), ...mine() });
    await call({ method: 'POST', path: `/${handle}/submit`, ...mine() });
    await approveLatest(handle);
    const revs = (await call({ path: `/${handle}/revisions`, ...mine() })).list as unknown as { revisionNo: number; status: string; body: string }[];
    expect(revs.map((r) => [r.revisionNo, r.status])).toEqual([[2, 'approved'], [1, 'superseded']]);
    expect(revs[1]!.body).toBe('History v1.');
  });

  it('refuses every edit path after 24 hours on the database clock, and the refusal does not depend on the browser', async () => {
    const handle = await publishedPost('Will age past the window.');
    await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Draft opened inside the window.'), ...mine() }); // an open draft exists
    await q(`update network_posts set published_at = now() - interval '24 hours 1 minute' where handle=$1`, [handle]);
    const view = await call({ path: `/${handle}`, ...mine() });
    expect(view.data).toMatchObject({ editable: false, editRemainingSeconds: 0 });

    const edit = await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Late edit.'), ...mine() });
    expect(edit.status).toBe(409); expect(edit.code).toBe('NETWORK_EDIT_WINDOW_CLOSED');
    const submit = await call({ method: 'POST', path: `/${handle}/submit`, ...mine() });
    expect(submit.status).toBe(409); expect(submit.code).toBe('NETWORK_EDIT_WINDOW_CLOSED');
    expect((await q(`select count(*)::int n from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1`, [handle]))[0].n).toBe(2); // nothing new was written
  });

  it('allows the edit just inside the window (23 h 59 min)', async () => {
    const handle = await publishedPost('Edge of the window.');
    await q(`update network_posts set published_at = now() - interval '23 hours 59 minutes' where handle=$1`, [handle]);
    expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Still in time.'), ...mine() })).status).toBe(200);
  });

  it('archives (hidden from the feed, still listed and restorable) and keeps the original deadline', async () => {
    const handle = await publishedPost('Archive me.');
    const feed = createNetworkFeedSource(buildDb(client));
    const visible = async () => (await feed.listVisible({ customerId: null as never, cursor: null, limit: 100, filter: 'all', includeBusinessPosts: true, includeCustomerPosts: false })).items.some((i) => i.body.includes('Archive me.'));
    expect(await visible()).toBe(true);
    const original = await publishedAt(handle);

    const archived = await call({ method: 'POST', path: `/${handle}/archive`, ...mine() });
    expect(archived.data).toMatchObject({ state: 'archived', stage: 'archived', canRestore: true, canArchive: false });
    expect(await visible()).toBe(false);
    expect((await call({ ...mine() })).list.some((p) => p.handle === handle && p.stage === 'archived')).toBe(true); // stays in the owner's list
    expect((await publishedAt(handle)).getTime()).toBe(original.getTime());
    expect((await call({ method: 'POST', path: `/${handle}/archive`, ...mine() })).status).toBe(200); // idempotent

    // An archived post is still subject to the ORIGINAL deadline: editable inside it, refused after it.
    expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Edited while archived.'), ...mine() })).status).toBe(200);
    await q(`update network_posts set published_at = now() - interval '25 hours' where handle=$1`, [handle]);
    expect((await call({ method: 'POST', path: `/${handle}/submit`, ...mine() })).code).toBe('NETWORK_EDIT_WINDOW_CLOSED');

    const restored = await call({ method: 'POST', path: `/${handle}/restore`, ...mine() });
    expect(restored.data).toMatchObject({ state: 'published', stage: 'live', canRestore: false });
    expect(await visible()).toBe(true);
    expect((await call({ method: 'POST', path: `/${handle}/restore`, ...mine() })).status).toBe(200); // idempotent
  });

  it('a draft that was never published can be discarded but not restored, and a suspended post cannot be archived by its publisher', async () => {
    const draft = (await call({ method: 'POST', body: body('Never published.'), ...mine() })).data.handle;
    expect((await call({ method: 'POST', path: `/${draft}/archive`, ...mine() })).data.state).toBe('withdrawn');
    expect((await call({ method: 'POST', path: `/${draft}/restore`, ...mine() })).status).toBe(409);
    const live = await publishedPost('To be suspended.');
    await q(`update network_posts set state='suspended' where handle=$1`, [live]);
    const refused = await call({ method: 'POST', path: `/${live}/archive`, ...mine() });
    expect(refused.status).toBe(409); expect(refused.code).toBe('NETWORK_POST_SUSPENDED');
  });
});
