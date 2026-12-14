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
import { NetworkBusinessPostService } from '../../src/network/network-business-post.service';
import { NetworkPostService } from '../../src/network/network-post.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken, signImpersonationToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';
import { FakeR2Bucket } from '../../src/assets/r2-asset-store';
import { findVisiblePostImage } from '../../src/network/network-post-image.routes';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

/**
 * BCOMM-03 against real PostgreSQL (migration 0091): business post authoring through the real route, tenant resolution and RBAC, then the
 * platform moderation service for the decision. Covers the lifecycle, one-approver publication, self-approval, cross-tenant isolation, the
 * publishing control, impersonation, the daily cap, direct-SQL bypass attempts and non-effect on every loyalty / points table.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'network-business-posts-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/network/business-posts', networkBusinessPostRoutes);
app.onError(errorHandler);

type Call = { method?: string; path?: string; token?: string; businessId?: string; body?: unknown; env?: Record<string, unknown> };
async function call(c: Call) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json' });
  if (c.token) headers.set('Authorization', `Bearer ${c.token}`);
  if (c.businessId) headers.set('X-Business-Id', c.businessId);
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    JWT_ACCESS_SECRET: SECRET,
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
    COMMUNITY_POST_IMAGES_ENABLED: 'true',
    NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true',
    NETWORK_BUSINESS_DAILY_POST_CAP: '60', // the cap itself is exercised in its own test on a business of its own
    ...c.env,
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/network/business-posts${c.path ?? ''}`,
    { method: c.method ?? 'GET', headers, ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  type PostData = { handle: string; body: string; stage: string; latestStatus: string; latestRevisionNo: number; reasonCode: string | null; state: string };
  let json: { data?: PostData; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain text */ }
  return { status: res.status, text, cache: res.headers.get('cache-control'), data: (json.data ?? {}) as PostData, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('business posts (real HTTP, real PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  // Public display names must not look like a phone number (the profile validator refuses digit runs), so they use a digit-free form of the run id.
  const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  let bizA = ''; let bizB = ''; let bizC = '';
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  let moderation: NetworkPostService;
  const body = (text = 'We open a second counter this Saturday.') => ({ body: text, contentLocale: 'en' });

  async function publishProfile(biz: string, owner: string, reviewer: string) {
    const profiles = new BusinessProfileService(buildDb(client));
    const catalog = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (catalog) await q('update businesses set category_id=$2 where id=$1', [biz, catalog]);
    const draft = await profiles.saveDraft(biz, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example',
      translations: [{ locale: 'en', displayName: `Cafe ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(biz, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
  }

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    const admin = createRepositories(buildDb(client));
    const user = async (label: string) => (await admin.users.create({
      email: `bp3-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active',
    })).id;
    for (const k of ['ownerA', 'managerA', 'staffA', 'ownerB', 'ownerC', 'mod1', 'mod2', 'outsider']) id[k] = await user(k);
    bizA = (await admin.businesses.create({ name: 'Post A', slug: `bp3-a-${run}` })).id;
    bizB = (await admin.businesses.create({ name: 'Post B', slug: `bp3-b-${run}` })).id;
    bizC = (await admin.businesses.create({ name: 'Post C (no profile)', slug: `bp3-c-${run}` })).id;
    const provisioning = new RoleProvisioningService(admin);
    for (const [biz, owner] of [[bizA, id.ownerA!], [bizB, id.ownerB!], [bizC, id.ownerC!]] as const) {
      const roles = await provisioning.seedDefaultRoles(biz, owner);
      await admin.userBusinessRoles.grant({ userId: owner, businessId: biz, branchId: null, roleId: roles.Owner, createdBy: owner });
      if (biz === bizA) {
        await admin.userBusinessRoles.grant({ userId: id.managerA!, businessId: biz, branchId: null, roleId: roles.Manager, createdBy: owner });
        await admin.userBusinessRoles.grant({ userId: id.staffA!, businessId: biz, branchId: null, roleId: roles.Staff, createdBy: owner });
      }
    }
    for (const [k, v] of Object.entries(id)) tok[k] = await signAccessToken(v, SECRET);
    await publishProfile(bizA, id.ownerA!, id.mod1!);
    await publishProfile(bizB, id.ownerB!, id.mod1!);
    moderation = new NetworkPostService(buildDb(client));
  });
  afterAll(async () => { await client?.end(); });

  const own = (t = 'ownerA', b = () => bizA) => ({ token: tok[t]!, businessId: b() });

  it('draft -> preview -> submit -> ONE platform approver publishes it under the business; the author cannot approve; history stays', async () => {
    const created = await call({ method: 'POST', body: body(), ...own() });
    expect(created.status, created.text).toBe(201);
    expect(created.cache).toBeNull();
    const handle = created.data.handle as string;
    expect(created.data).toMatchObject({ stage: 'draft', latestStatus: 'draft', body: body().body });

    const edited = await call({ method: 'PUT', path: `/${handle}/draft`, body: body('We open a second counter this Sunday.'), ...own() });
    expect(edited.data.body).toContain('Sunday');
    expect((await call({ path: `/${handle}`, ...own() })).data.body).toContain('Sunday'); // preview of the draft

    const submitted = await call({ method: 'POST', path: `/${handle}/submit`, ...own() });
    expect(submitted.data.stage).toBe('awaiting_review');
    expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Late edit'), ...own() })).status).toBe(409);

    const revisionId = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [handle]))[0].id as string;
    await expect(moderation.approve(revisionId, id.ownerA!)).rejects.toMatchObject({ code: 'NETWORK_SELF_APPROVAL' });
    const decided = await moderation.approve(revisionId, id.mod2!);
    expect(decided.status).toBe('published'); // exactly one approver for a business post
    const live = await call({ path: `/${handle}`, ...own() });
    expect(live.data).toMatchObject({ stage: 'live', state: 'published', latestStatus: 'approved' });
    const row = (await q(`select content_class, business_id, author_user_id from network_posts where handle=$1`, [handle]))[0];
    expect(row).toMatchObject({ content_class: 'business', business_id: bizA, author_user_id: id.ownerA });

    // Re-editing a live post opens revision 2 without removing the live revision.
    const second = await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Updated opening hours.'), ...own() });
    expect(second.data).toMatchObject({ latestRevisionNo: 2, stage: 'live' });
    expect((await q(`select state from network_posts where handle=$1`, [handle]))[0].state).toBe('published');

    const archived = await call({ method: 'POST', path: `/${handle}/archive`, ...own() });
    expect(archived.data).toMatchObject({ stage: 'archived', state: 'archived' });
    // OPS-COR-01B: an archived post stays editable inside its ORIGINAL 24 h window (archiving is not deletion); it is refused after it (see ops-cor-01b test).
    expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('x'), ...own() })).status).toBe(200);
    // Archiving never deletes: every revision is still there.
    expect(Number((await q(`select count(*)::int n from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1`, [handle]))[0].n)).toBe(2);
  });

  it('a rejected revision shows its moderator reason code; the business can fix and resubmit', async () => {
    const created = await call({ method: 'POST', body: body('Special offer on all drinks.'), ...own() });
    const handle = created.data.handle as string;
    await call({ method: 'POST', path: `/${handle}/submit`, ...own() });
    const revisionId = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [handle]))[0].id as string;
    await moderation.reject(revisionId, id.mod1!, 'misleading_claim');
    const view = await call({ path: `/${handle}`, ...own() });
    expect(view.data).toMatchObject({ stage: 'rejected', reasonCode: 'misleading_claim' });
    const fixed = await call({ method: 'PUT', path: `/${handle}/draft`, body: body('Two coffees for the price of one on Friday.'), ...own() });
    expect(fixed.data).toMatchObject({ latestRevisionNo: 2, stage: 'draft', reasonCode: null });
    expect((await call({ method: 'POST', path: `/${handle}/submit`, ...own() })).data.stage).toBe('awaiting_review');
  });

  it('content rules: plain text only, no markup, no personal data, https links only', async () => {
    for (const bad of [
      { ...body('<b>hi</b>') }, { ...body('Call +44 20 7946 0958 now') }, { ...body('Mail us a@b.co') }, { ...body('Hello @someone') },
      { ...body('ok'), linkUrl: 'http://insecure.example' }, { ...body(''), contentLocale: 'en' }, { body: 'x', contentLocale: 'de' },
    ]) {
      const res = await call({ method: 'POST', body: bad, ...own() });
      expect([400, 422], JSON.stringify(bad)).toContain(res.status);
    }
  });

  it('MEDIA-02F: a business post carries an optional title and a category label; both are validated, bound to the revision digest, immutable once submitted, and shown in the Feed', async () => {
    const rewardsBefore = Number((await q(`select count(*)::int n from loyalty_rewards`))[0].n);
    const created = await call({ method: 'POST', body: { ...body('Fresh bread every morning #bakery'), title: 'Morning bakes', category: 'product' }, ...own() });
    expect(created.status).toBe(201);
    const handle = created.data.handle as string;
    expect(created.data).toMatchObject({ title: 'Morning bakes', category: 'product' });
    for (const bad of [{ category: 'free_money' }, { title: 'x'.repeat(121) }, { title: 'Hi <b>' }, { title: 'Mail a@b.co' }]) {
      expect([400, 422], JSON.stringify(bad)).toContain((await call({ method: 'POST', body: { ...body('Ok text'), ...bad }, ...own() })).status);
    }
    // History that predates titles and categories stays valid and untitled.
    const plain = await call({ method: 'POST', body: body('Plain post without extras'), ...own() });
    expect(plain.data).toMatchObject({ title: null, category: null });
    await call({ method: 'POST', path: `/${handle}/submit`, ...own() });
    const rev = (await q(`select r.id, r.content_digest from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [handle]))[0];
    await expect(client.query(`update network_post_revisions set category='event' where id=$1`, [rev.id])).rejects.toThrow(/immutable/);
    await expect(client.query(`update network_post_revisions set title='Other' where id=$1`, [rev.id])).rejects.toThrow(/immutable/);
    const draftRev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1`, [plain.data.handle]))[0].id as string;
    await expect(client.query(`update network_post_revisions set category='free_money' where id=$1`, [draftRev])).rejects.toThrow(/network_rev_category_valid/);
    const approved = await moderation.approve(rev.id as string, id.mod2!);
    expect(approved.status).toBe('published');
    const feed = createNetworkFeedSource(buildDb(client));
    const item = (await feed.listVisible({ customerId: randomUUID(), cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeBusinessImages: true, includeCustomerPosts: false })).items.find((i) => i.handle === handle);
    expect(item).toMatchObject({ contentClass: 'business_post', title: 'Morning bakes', category: 'product', body: 'Fresh bread every morning #bakery' });
    // SEC-MEDIA-20: business publishing needs no official authority: this whole lifecycle ran with no platform owner designated and no delegation.
    expect(Number((await q(`select count(*)::int n from platform_owner_designations where ended_at is null`))[0].n)).toBe(0);
    // A category is a label only: publishing a special offer or loyalty reward post creates no reward record.
    expect(Number((await q(`select count(*)::int n from loyalty_rewards`))[0].n)).toBe(rewardsBefore);
  });

  it('MEDIA-FINAL-01A/01C: the publisher identity is the business\'s authoritative record (logo, verified status) and eligibility is a server-derived state', async () => {
    const svc = new NetworkBusinessPostService(buildDb(client));
    const feed = createNetworkFeedSource(buildDb(client));
    const inFeed = async (h: string) => (await feed.listVisible({ customerId: randomUUID(), cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeBusinessImages: true, includeCustomerPosts: false })).items.find((i) => i.handle === h);
    // A fresh business D with a published profile that has a ready logo asset of its own.
    const admin = createRepositories(buildDb(client));
    const owner = (await admin.users.create({ email: `bp3-ownerD-${run}@example.test`, fullName: 'ownerD', passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active' })).id;
    const bizD = (await admin.businesses.create({ name: 'Post D', slug: `bp3-d-${run}` })).id;
    const catalog = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (catalog) await q('update businesses set category_id=$2 where id=$1', [bizD, catalog]);
    const logo = (await q(`insert into business_assets (business_id, kind, storage_key, content_type, byte_size, sha256, width, height, status, ready_at)
      values ($1,'profile_logo',$2,'image/png',1000,$3,64,64,'ready',now()) returning id`, [bizD, `d-${run}`, 'a'.repeat(64)]))[0].id as string;
    const profiles = new BusinessProfileService(buildDb(client));
    const draft = await profiles.saveDraft(bizD, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example',
      translations: [{ locale: 'en', displayName: `Dcafe ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
      presentation: { logoAssetId: logo },
    } as never);
    // pending review: the profile is submitted and waiting
    expect(await svc.eligibility(bizD)).toMatchObject({ state: 'missing_requirements', canSubmit: false });
    const sub = await profiles.submit(bizD, { userId: owner, role: 'business' }, draft.revisionId!);
    expect(await svc.eligibility(bizD)).toMatchObject({ state: 'pending_review', canSubmit: false, identity: { logoAssetId: null, verified: false } });
    await profiles.approve(draft.revisionId!, { userId: id.mod1!, role: 'platform_admin' }, sub.digest);
    // eligible; the logo is the published profile's ready asset; not verified
    expect(await svc.eligibility(bizD)).toMatchObject({ state: 'eligible', canSubmit: true, identity: { logoAssetId: logo, verified: false } });

    // a published business post for D appears in the Feed with the logo asset id and NO badge
    const roles = await new RoleProvisioningService(admin).seedDefaultRoles(bizD, owner);
    await admin.userBusinessRoles.grant({ userId: owner, businessId: bizD, branchId: null, roleId: roles.Owner, createdBy: owner });
    const ownerTok = await signAccessToken(owner, SECRET);
    const post = await call({ method: 'POST', body: body('Identity check post'), token: ownerTok, businessId: bizD });
    expect(post.status, post.text).toBe(201);
    await call({ method: 'POST', path: `/${post.data.handle}/submit`, token: ownerTok, businessId: bizD });
    const rev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 and r.status='submitted'`, [post.data.handle]))[0].id as string;
    await moderation.approve(rev, id.mod2!);
    const plain = await inFeed(post.data.handle);
    expect(plain).toMatchObject({ contentClass: 'business_post', businessName: `Dcafe ${tag}`, businessLogoAssetId: logo });
    expect(plain?.businessVerified).toBeUndefined();

    // verification comes ONLY from the platform's verification record, and only while current. Subscription, plan or profile completeness confer nothing.
    // (Seeding only: the verification lifecycle and its triggers have their own suite; this test exercises the READ path, so the row is written directly.)
    await client.query('alter table business_verifications disable trigger business_verifications_guard_trg');
    try {
      await q(`insert into business_verifications (business_id, state, version, verified_at, expires_at) values ($1,'verified',1, now(), now() + interval '30 days')`, [bizD]);
      expect(await svc.eligibility(bizD)).toMatchObject({ identity: { verified: true } });
      expect((await inFeed(post.data.handle))?.businessVerified).toBe(true);
      await q(`update business_verifications set expires_at = now() - interval '1 minute' where business_id=$1`, [bizD]);
      expect((await svc.eligibility(bizD)).identity?.verified).toBe(false);
      expect((await inFeed(post.data.handle))?.businessVerified).toBeUndefined();
      await q(`update business_verifications set state='revoked', expires_at = null where business_id=$1`, [bizD]);
      expect((await inFeed(post.data.handle))?.businessVerified).toBeUndefined();
    } finally { await client.query('alter table business_verifications enable always trigger business_verifications_guard_trg'); }
    // another business never borrows this identity
    const other = await inFeed(post.data.handle);
    expect(other?.businessLogoAssetId).toBe(logo);
    expect((await svc.eligibility(bizA)).identity?.logoAssetId).toBeNull();

    // restricted: a suspended business, or a suspended public profile, is shown as restricted (no detail beyond that)
    await q(`update businesses set status='suspended' where id=$1`, [bizD]);
    try { expect(await svc.eligibility(bizD)).toMatchObject({ state: 'restricted', canSubmit: false }); } finally { await q(`update businesses set status='active' where id=$1`, [bizD]); }
    expect((await svc.eligibility(bizD)).state).toBe('eligible');
  });

  it('a post may link only to the business\'s own published website (or its subdomains); lookalike hosts and a business with no published profile cannot link', async () => {
    for (const ok of ['https://cafe.example/menu', 'https://www.cafe.example', 'https://shop.cafe.example/x?y=1']) {
      expect((await call({ method: 'POST', body: { ...body('Link check'), linkUrl: ok }, ...own() })).status, ok).toBe(201);
    }
    for (const bad of ['https://evil.example', 'https://cafe.example.evil.example', 'https://notcafe.example', 'https://cafe.example@evil.example']) {
      const res = await call({ method: 'POST', body: { ...body('Link check'), linkUrl: bad }, ...own() });
      expect([422], `${bad}: ${res.text}`).toContain(res.status);
    }
    const edit = await call({ method: 'POST', body: body('Edit target'), ...own() });
    const refused = await call({ method: 'PUT', path: `/${edit.data.handle}/draft`, body: { ...body('Edit target'), linkUrl: 'https://evil.example' }, ...own() });
    expect(refused.status).toBe(422);
    expect(refused.code).toBe('NETWORK_LINK_DOMAIN');
    expect([409, 422]).toContain((await call({ method: 'POST', body: { ...body('No profile'), linkUrl: 'https://cafe.example' }, ...own('ownerC', () => bizC) })).status); // no profile at all: never created
  });

  it('an unpublished business can prepare drafts (Community eligibility is the profile state, not B2B); it cannot submit until the profile is published', async () => {
    const before = await call({ path: '/eligibility', ...own('ownerC', () => bizC) });
    expect(before.status, before.text).toBe(200);
    expect(before.data).toMatchObject({ businessActive: true, profilePublished: false, canPrepareDrafts: true, canSubmit: false, missing: ['profile_published'] });
    const draft = await call({ method: 'POST', body: body('Draft before publication'), ...own('ownerC', () => bizC) });
    expect(draft.status, draft.text).toBe(201);
    expect(draft.data.stage).toBe('draft');
    const edit = await call({ method: 'PUT', path: `/${draft.data.handle}/draft`, body: body('Edited before publication'), ...own('ownerC', () => bizC) });
    expect(edit.status, edit.text).toBe(200);
    const refused = await call({ method: 'POST', path: `/${draft.data.handle}/submit`, ...own('ownerC', () => bizC) });
    expect(refused.status).toBe(409);
    expect(refused.code).toBe('NETWORK_PROFILE_NOT_PUBLISHED');
    expect((await q(`select state from network_posts where handle=$1`, [draft.data.handle]))[0].state).toBe('unpublished'); // never publicly visible
    const published = await call({ path: '/eligibility', ...own() });
    expect(published.data).toMatchObject({ businessActive: true, profilePublished: true, canSubmit: true, missing: [] });
  });

  it('submission needs a published profile and an active business', async () => {
    const created = await call({ method: 'POST', body: body('Hello from A'), ...own() });
    await q(`update businesses set status='suspended' where id=$1`, [bizA]);
    try {
      const refused = await call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own() });
      expect([403, 409], refused.text).toContain(refused.status); // refused at tenant resolution or by the service, never submitted
      expect((await q(`select r.status from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1`, [created.data.handle]))[0].status).toBe('draft');
    } finally {
      await q(`update businesses set status='active' where id=$1`, [bizA]);
    }
  });

  it('the database refuses to publish a business post when the profile is unpublished or the business suspended, and to publish with no approver (direct SQL)', async () => {
    const submitNew = async (text: string) => {
      const created = await call({ method: 'POST', body: body(text), ...own() });
      const handle = created.data.handle as string;
      await call({ method: 'POST', path: `/${handle}/submit`, ...own() });
      const post = (await q('select id from network_posts where handle=$1', [handle]))[0].id as string;
      const rev = (await q(`select id from network_post_revisions where post_id=$1 and status='submitted'`, [post]))[0].id as string;
      return { post, rev };
    };
    const live = (post: string, rev: string) => q(`update network_posts set state='published', live_revision_id=$2, published_at=now(), expires_at=now()+interval '1 day' where id=$1`, [post, rev]);
    // 1. Approved revision with NO recorded approver: going live is refused.
    const a = await submitNew('Direct SQL probe one');
    await q(`update network_post_revisions set status='approved', decided_at=now(), decided_by=$2 where id=$1`, [a.rev, id.mod2]);
    await expect(live(a.post, a.rev)).rejects.toThrow(/one distinct platform approver/);
    // 2. One real approver but the business suspended: refused; with the business active again it is allowed (one approver suffices).
    const b = await submitNew('Direct SQL probe two');
    await q('insert into network_revision_approvals(revision_id, approver_user_id) values ($1,$2)', [b.rev, id.mod2]);
    await q(`update network_post_revisions set status='approved', decided_at=now(), decided_by=$2 where id=$1`, [b.rev, id.mod2]);
    await q(`update businesses set status='suspended' where id=$1`, [bizA]);
    try {
      await expect(live(b.post, b.rev)).rejects.toThrow(/published profile and an active business/);
    } finally {
      await q(`update businesses set status='active' where id=$1`, [bizA]);
    }
    await expect(live(b.post, b.rev)).resolves.toBeDefined();
    const post = b.post;
    await expect(q(`update network_posts set business_id=$2 where id=$1`, [post, bizB])).rejects.toThrow(/identity is immutable/);
    await expect(q(`insert into network_posts(handle, content_class, author_user_id) values ('${'A'.repeat(22)}', 'business', $1)`, [id.ownerA])).rejects.toThrow(/business_scope/);
  });

  it('cross-tenant: another business can neither read nor change this business\'s posts, with the same generic 404', async () => {
    const mine = await call({ method: 'POST', body: body('Private to A'), ...own() });
    const handle = mine.data.handle as string;
    for (const attempt of [
      call({ path: `/${handle}`, ...own('ownerB', () => bizB) }),
      call({ method: 'PUT', path: `/${handle}/draft`, body: body('hijack'), ...own('ownerB', () => bizB) }),
      call({ method: 'POST', path: `/${handle}/submit`, ...own('ownerB', () => bizB) }),
      call({ method: 'POST', path: `/${handle}/archive`, ...own('ownerB', () => bizB) }),
    ]) expect((await attempt).status).toBe(404);
    const listB = await call({ ...own('ownerB', () => bizB) });
    expect(JSON.stringify(listB.data)).not.toContain('Private to A');
    // B owner naming A's business is refused by tenant resolution.
    expect([401, 403, 404]).toContain((await call({ token: tok.ownerB!, businessId: bizA })).status);
  });

  it('authorization: a manager, cashier-level staff, an outsider and an anonymous caller cannot manage posts (server-side)', async () => {
    for (const who of ['managerA', 'staffA', 'outsider']) {
      expect([401, 403], who).toContain((await call({ ...own(who) })).status);
      expect([401, 403], who).toContain((await call({ method: 'POST', body: body(), ...own(who) })).status);
    }
    expect([401, 403]).toContain((await call({ businessId: bizA })).status);
    // The business role can never moderate: a business user has no path to the platform service, and cannot approve via the business routes.
    expect((await call({ method: 'POST', path: '/approve', ...own() })).status).toBeGreaterThanOrEqual(400);
  });

  it('the publishing control fails closed: every write answers 404 when it is not exactly "true", reads of own history still work', async () => {
    const created = await call({ method: 'POST', body: body('Before the control closes'), ...own() });
    const handle = created.data.handle as string;
    for (const value of [undefined, 'false', 'TRUE', '1', 'yes', '', true]) {
      const env = { NETWORK_BUSINESS_PUBLISHING_ENABLED: value };
      expect((await call({ method: 'POST', body: body('x'), env, ...own() })).status, String(value)).toBe(404);
      expect((await call({ method: 'PUT', path: `/${handle}/draft`, body: body('x'), env, ...own() })).status).toBe(404);
      expect((await call({ method: 'POST', path: `/${handle}/submit`, env, ...own() })).status).toBe(404);
      expect((await call({ method: 'POST', path: `/${handle}/archive`, env, ...own() })).status).toBe(404);
      const read = await call({ path: `/${handle}`, env, ...own() });
      expect(read.status).toBe(200); // history stays readable
    }
  });

  it('an impersonation session can read but never author', async () => {
    const imp = (await signImpersonationToken(id.ownerA!, id.mod1!, SECRET)).token;
    const readImp = await call({ token: imp, businessId: bizA, env: { PLATFORM_IMPERSONATION_ENABLED: 'true' } });
    expect(readImp.status, readImp.text).toBe(200);
    const write = await call({ method: 'POST', body: body(), token: imp, businessId: bizA, env: { PLATFORM_IMPERSONATION_ENABLED: 'true' } });
    expect(write.status).toBe(403);
    expect(write.code).toBe('IMPERSONATION_READ_ONLY');
  });

  it('the daily cap bounds a business and is race-safe', async () => {
    const before = Number((await q(`select count(*)::int n from network_posts where business_id=$1 and created_at > now() - interval '24 hours'`, [bizB]))[0].n);
    const attempts = await Promise.all(Array.from({ length: 8 }, (_, i) => call({ method: 'POST', body: body(`Cap probe ${i}`), env: { NETWORK_BUSINESS_DAILY_POST_CAP: '5' }, ...own('ownerB', () => bizB) })));
    const created = attempts.filter((r) => r.status === 201).length;
    expect(created).toBe(Math.max(0, 5 - before));
    expect(attempts.filter((r) => r.status === 429).every((r) => r.code === 'NETWORK_DAILY_CAP')).toBe(true);
  });

  it('writes audit evidence without post text, and never touches loyalty, points, consent or customer data', async () => {
    const tables = ['community_memberships', 'community_point_accounts', 'community_point_transactions', 'consent_grants', 'customers', 'loyalty_accounts', 'loyalty_transactions'];
    const fingerprint = async () => Object.fromEntries(await Promise.all(tables.map(async (t) =>
      [t, (await q(`select count(*)::int n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from ${t} x`))[0]])));
    const before = await fingerprint();
    const c = await call({ method: 'POST', body: body('Audit probe text'), ...own() });
    await call({ method: 'POST', path: `/${c.data.handle}/submit`, ...own() });
    expect(await fingerprint()).toEqual(before);
    const postId = (await q('select id from network_posts where handle=$1', [c.data.handle]))[0].id as string;
    const audits = await q(`select action, metadata::text d from audit_log where entity_id=$1 order by created_at`, [postId]);
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['network.business_post_draft_created', 'network.business_post_submitted']));
    expect(JSON.stringify(audits)).not.toContain('Audit probe text');
  });
  describe('post image attachment', () => {
    const bucket = new FakeR2Bucket();
    const png = (w: number, h: number, salt = 0) => {
      const b = new Uint8Array(57); // IHDR + IDAT + IEND (CRCs are not checked); the salt makes the checksum unique per test
      b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
      new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
      b.set([0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, salt & 255, (salt >> 8) & 255, 0, 0], 33);
      b.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0], 45);
      return b;
    };
    async function upload(token: string, biz: string, bytes: Uint8Array, type = 'image/png', env: Record<string, unknown> = { ASSET_BUCKET: bucket }) {
      const pending: Promise<unknown>[] = [];
      const res = await app.request('/api/v1/network/business-posts/images', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Business-Id': biz, 'content-type': type, 'content-length': String(bytes.byteLength) }, body: bytes,
      }, {
        HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET,
        API_RATE_LIMITER: { limit: async () => ({ success: true }) }, NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', COMMUNITY_POST_IMAGES_ENABLED: 'true', ...env,
      } as unknown as Bindings, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
      await Promise.all(pending);
      const json = (await res.json().catch(() => ({}))) as { data?: { id: string }; error?: { code: string } };
      return { status: res.status, id: json.data?.id as string, code: json.error?.code };
    }
    const preview = async (token: string, biz: string, assetId: string) => {
      const pending: Promise<unknown>[] = [];
      const res = await app.request(`/api/v1/network/business-posts/images/${assetId}`, { headers: { Authorization: `Bearer ${token}`, 'X-Business-Id': biz } }, {
        HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET,
        API_RATE_LIMITER: { limit: async () => ({ success: true }) }, NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', COMMUNITY_POST_IMAGES_ENABLED: 'true', ASSET_BUCKET: bucket,
      } as unknown as Bindings, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
      await Promise.all(pending);
      return res;
    };

    it('uploads, attaches to a draft, previews privately, is tenant-scoped, and reaches moderators only once submitted', async () => {
      const up = await upload(tok.ownerA!, bizA, png(640, 480, 1));
      expect(up.status).toBe(201);
      const again = await upload(tok.ownerA!, bizA, png(640, 480, 1));
      expect(again.status).toBe(200);
      expect(again.id).toBe(up.id);

      const created = await call({ method: 'POST', body: { ...body('Picture post'), imageAssetId: up.id }, ...own() });
      expect(created.status, created.text).toBe(201);
      const handle = created.data.handle as string;
      expect((created.data as unknown as { imageAssetId: string }).imageAssetId).toBe(up.id);

      const mine = await preview(tok.ownerA!, bizA, up.id);
      expect(mine.status).toBe(200);
      expect(mine.headers.get('cache-control')).toBe('private, no-store');
      expect(mine.headers.get('content-type')).toBe('image/png');
      expect((await preview(tok.ownerB!, bizB, up.id)).status).toBe(404); // another business never sees it
      // Another business cannot attach it to its own post either.
      const stolen = await call({ method: 'POST', body: { ...body('Not mine'), imageAssetId: up.id }, ...own('ownerB', () => bizB) });
      expect([404, 422]).toContain(stolen.status);

      const revisionBefore = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1`, [handle]))[0].id as string;
      expect(await moderation.submittedRevisionImage(revisionBefore)).toBeNull(); // a draft is never visible to moderators
      await call({ method: 'POST', path: `/${handle}/submit`, ...own() });
      expect(await moderation.submittedRevisionImage(revisionBefore)).toEqual({ assetId: up.id, businessId: bizA });
      // Once submitted the revision is immutable, image included (database trigger).
      await expect(q(`update network_post_revisions set image_asset_id = null where id=$1`, [revisionBefore])).rejects.toThrow();
    });

    it('refuses bad bytes, an unconfigured bucket, the wrong role, an unknown or removed image, and a closed publishing control', async () => {
      expect((await upload(tok.ownerA!, bizA, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/svg+xml')).status).toBe(422);
      expect((await upload(tok.ownerA!, bizA, png(64, 64, 2))).status).toBe(422); // below the 200 px minimum
      expect((await upload(tok.ownerA!, bizA, png(640, 480, 3), 'image/png', {})).status).toBe(503);
      expect((await upload(tok.staffA!, bizA, png(640, 480, 4))).status).toBe(403);
      expect((await upload(tok.ownerA!, bizA, png(640, 480, 5), 'image/png', { ASSET_BUCKET: bucket, NETWORK_BUSINESS_PUBLISHING_ENABLED: 'false' })).status).toBe(404);
      const unknown = await call({ method: 'POST', body: { ...body('Unknown image'), imageAssetId: randomUUID() }, ...own() });
      expect(unknown.status).toBe(422);
      expect(unknown.code).toBe('NETWORK_IMAGE_INVALID');
      const other = await q(`select id from business_assets where kind <> 'post_image' limit 1`);
      if (other[0]) expect((await call({ method: 'POST', body: { ...body('Wrong kind'), imageAssetId: other[0].id }, ...own() })).code).toBe('NETWORK_IMAGE_INVALID');
    });
    it('CP2-03: an image is visible to customers only while its post is approved, published, unexpired, and its business and profile are eligible', async () => {
      const feed = createNetworkFeedSource(buildDb(client));
      const customerId = randomUUID();
      const feedItem = async (handle: string) =>
        (await feed.listVisible({ customerId, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: true, includeBusinessImages: true, includeCustomerPosts: false })).items.find((i) => i.handle === handle);
      const asset = await upload(tok.ownerA!, bizA, png(640, 480, 11));
      const withImage = (await call({ method: 'POST', body: { ...body('Approved picture post'), imageAssetId: asset.id }, ...own() })).data.handle as string;
      const textOnly = (await call({ method: 'POST', body: body('Text only post CP2-03'), ...own() })).data.handle as string;
      const revisionOf = async (h: string) => (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 order by r.revision_no desc limit 1`, [h]))[0].id as string;

      // Draft and pending: no image access, no feed item.
      expect(await findVisiblePostImage(buildDb(client), withImage)).toBeNull();
      await call({ method: 'POST', path: `/${withImage}/submit`, ...own() });
      await call({ method: 'POST', path: `/${textOnly}/submit`, ...own() });
      expect(await findVisiblePostImage(buildDb(client), withImage)).toBeNull();
      expect(await feedItem(withImage)).toBeUndefined();

      // Rejected: still no access.
      await moderation.reject(await revisionOf(withImage), id.mod1!, 'misleading_claim');
      expect(await findVisiblePostImage(buildDb(client), withImage)).toBeNull();
      expect(await feedItem(withImage)).toBeUndefined();

      // Fix, resubmit, approve: image visible and the feed carries the reference.
      await call({ method: 'PUT', path: `/${withImage}/draft`, body: { ...body('Approved picture post, fixed'), imageAssetId: asset.id }, ...own() });
      await call({ method: 'POST', path: `/${withImage}/submit`, ...own() });
      await moderation.approve(await revisionOf(withImage), id.mod2!);
      await moderation.approve(await revisionOf(textOnly), id.mod2!);
      expect(await findVisiblePostImage(buildDb(client), withImage)).toMatchObject({ assetId: asset.id, businessId: bizA, status: 'ready' });
      expect((await feedItem(withImage))?.imageHandle).toBe(withImage);
      // A text-only post keeps its exact original shape, and has no image to serve.
      expect(await feedItem(textOnly)).toBeDefined();
      expect('imageHandle' in (await feedItem(textOnly))!).toBe(false);
      expect(await findVisiblePostImage(buildDb(client), textOnly)).toBeNull();
      // Official or unknown handles never resolve.
      expect(await findVisiblePostImage(buildDb(client), 'A'.repeat(22))).toBeNull();

      // Revocation: each ineligibility closes the image on the very next request, and reopening restores it (nothing is cached or signed).
      const eligible = async () => (await findVisiblePostImage(buildDb(client), withImage)) !== null;
      await q(`update businesses set status='suspended' where id=$1`, [bizA]);
      expect(await eligible()).toBe(false); expect(await feedItem(withImage)).toBeUndefined();
      await q(`update businesses set status='active' where id=$1`, [bizA]);
      expect(await eligible()).toBe(true);
      await q(`update business_public_profiles set publication_state='withdrawn', version=version+1 where business_id=$1`, [bizA]);
      expect(await eligible()).toBe(false); expect(await feedItem(withImage)).toBeUndefined();
      await q(`update business_public_profiles set publication_state='published', version=version+1 where business_id=$1`, [bizA]);
      expect(await eligible()).toBe(true);
      await q(`update network_posts set published_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where handle=$1`, [withImage]);
      expect(await eligible()).toBe(false);
      await q(`update network_posts set published_at = now(), expires_at = now() + interval '30 days' where handle=$1`, [withImage]);
      expect(await eligible()).toBe(true);
      await q(`update business_assets set status='removed', removed_at=now() where id=$1`, [asset.id]);
      expect(await eligible()).toBe(false); // a removed image is a graceful absence, the post stays visible as text
      expect(await feedItem(withImage)).toBeDefined();
      expect('imageHandle' in (await feedItem(withImage))!).toBe(false);
      // Withdrawn (archived) post: no access.
      await q(`update business_assets set status='ready', removed_at=null where id=$1`, [asset.id]).catch(() => undefined); // revival is refused by trigger: the image stays closed
      await call({ method: 'POST', path: `/${withImage}/archive`, ...own() });
      expect(await eligible()).toBe(false);
      expect(await feedItem(withImage)).toBeUndefined();
    });
  });
});
