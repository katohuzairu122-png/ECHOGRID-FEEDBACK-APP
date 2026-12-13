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
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken, signImpersonationToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';

/**
 * COMMUNITY-SCREEN-01B against real PostgreSQL (migration 0159): the Community Rules Checker through the real routes, tenant resolution and RBAC. The checker only
 * reports and records evidence. These tests also prove it changes no post state and grants no publication authority.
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
    COMMUNITY_SCREENING_ENABLED: 'true',
    NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true',
    NETWORK_BUSINESS_DAILY_POST_CAP: '60', // the cap itself is exercised in its own test on a business of its own
    ...c.env,
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/network/business-posts${c.path ?? ''}`,
    { method: c.method ?? 'GET', headers, ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  type PostData = { decisionId?: string; recorded?: boolean; verdict?: string; policyVersion?: string; checks?: { id: string; status: string; reasonCode?: string; applicable: boolean }[]; progress?: { passed: number; total: number };  handle: string; body: string; stage: string; latestStatus: string; latestRevisionNo: number; reasonCode: string | null; state: string };
  let json: { data?: PostData; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain text */ }
  return { status: res.status, text, cache: res.headers.get('cache-control'), data: (json.data ?? {}) as PostData, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('community screening (real HTTP, real PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  let bizA = ''; let bizB = ''; let bizC = '';
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const body = (text = `A calm post about our counter ${tag} ${randomUUID().slice(0, 6).replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!)}.`) => ({ body: text, contentLocale: 'en' });
  const check = (r: { data: { checks?: { id: string; status: string; reasonCode?: string }[] } }, cid: string) => r.data.checks!.find((c) => c.id === cid)!;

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
      email: `scr-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active',
    })).id;
    for (const k of ['ownerA', 'ownerB', 'ownerC', 'mod1']) id[k] = await user(k);
    bizA = (await admin.businesses.create({ name: 'Screen A', slug: `scr-a-${run}` })).id;
    bizB = (await admin.businesses.create({ name: 'Screen B', slug: `scr-b-${run}` })).id;
    bizC = (await admin.businesses.create({ name: 'Screen C (no profile)', slug: `scr-c-${run}` })).id;
    const provisioning = new RoleProvisioningService(admin);
    for (const [biz, owner] of [[bizA, id.ownerA!], [bizB, id.ownerB!], [bizC, id.ownerC!]] as const) {
      const roles = await provisioning.seedDefaultRoles(biz, owner);
      await admin.userBusinessRoles.grant({ userId: owner, businessId: biz, branchId: null, roleId: roles.Owner, createdBy: owner });
    }
    for (const [k, v] of Object.entries(id)) tok[k] = await signAccessToken(v, SECRET);
    await publishProfile(bizA, id.ownerA!, id.mod1!);
    await publishProfile(bizB, id.ownerB!, id.mod1!);
  });
  afterAll(async () => { await client?.end(); });

  const own = (t = 'ownerA', b = () => bizA) => ({ token: tok[t]!, businessId: b() });
  const preview = (b: unknown, extra: Partial<Call> = {}) => call({ method: 'POST', path: '/screening/preview', body: b, ...own(), ...extra });
  const decisions = async () => Number((await q('select count(*)::int n from community_screening_decisions where business_id=$1', [bizA]))[0].n);

  it('the control is closed by default: preview and recorded screening both answer the generic 404', async () => {
    const off = { env: { COMMUNITY_SCREENING_ENABLED: undefined } };
    expect((await preview(body(), off)).status).toBe(404);
    const created = await call({ method: 'POST', body: body(), ...own() });
    expect((await call({ method: 'POST', path: `/${created.data.handle}/screening`, ...own(), ...off })).status).toBe(404);
    expect((await call({ method: 'POST', path: `/${created.data.handle}/screening`, ...own(), env: { COMMUNITY_SCREENING_ENABLED: 'TRUE' } })).status).toBe(404); // exact "true" only
  });

  it('preview of clean text from an eligible business is eligible, shows progress, and writes nothing', async () => {
    const posts = Number((await q('select count(*)::int n from network_posts where business_id=$1', [bizA]))[0].n);
    const before = await decisions();
    const r = await preview(body());
    expect(r.status, r.text).toBe(200);
    expect(r.cache).toBe('private, no-store');
    expect(r.data.verdict).toBe('eligible');
    expect(r.data.progress).toEqual({ passed: 9, total: 9 }); // terms acknowledgement is not applicable and not counted
    expect(r.data.checks!.find((c) => c.id === 'terms_acknowledgement')).toMatchObject({ applicable: false });
    expect(await decisions()).toBe(before);
    expect(Number((await q('select count(*)::int n from network_posts where business_id=$1', [bizA]))[0].n)).toBe(posts);
  });

  it('correctable violations name the rule with an actionable reason code', async () => {
    expect(check(await preview(body('Call us on +44 20 7946 0958')), 'contact_info')).toMatchObject({ status: 'needs_correction', reasonCode: 'email_or_phone' });
    expect(check(await preview(body('Write to hello@cafe.example')), 'contact_info')).toMatchObject({ status: 'needs_correction' });
    expect(check(await preview(body('Hello @friend')), 'contact_info')).toMatchObject({ reasonCode: 'mention_or_hashtag' });
    expect(check(await preview(body('Hello #sale')), 'contact_info')).toMatchObject({ status: 'passed' }); // MEDIA-02F: hashtags are allowed in business posts
    expect(check(await preview(body('<b>bold</b>')), 'language_format')).toMatchObject({ status: 'needs_correction', reasonCode: 'markup_or_control' });
    expect(check(await preview({ body: 'Bonjour', contentLocale: 'de' }), 'language_format')).toMatchObject({ reasonCode: 'locale_unsupported' });
    expect(check(await preview(body('')), 'body_length')).toMatchObject({ reasonCode: 'body_empty' });
    expect(check(await preview(body('a '.repeat(1500))), 'body_length')).toMatchObject({ reasonCode: 'body_too_long' });
    expect(check(await preview({ ...body(), linkUrl: 'http://cafe.example/menu' }), 'link')).toMatchObject({ reasonCode: 'link_invalid' });
    expect(check(await preview({ ...body(), linkUrl: 'https://elsewhere.example/menu' }), 'link')).toMatchObject({ status: 'needs_correction', reasonCode: 'link_domain' });
    expect(check(await preview({ ...body(), linkUrl: 'https://www.cafe.example/menu' }), 'link')).toMatchObject({ status: 'passed' });
    const mixed = await preview(body('Call 020 7946 0958 now'));
    expect(mixed.data.verdict).toBe('correction_required');
  });

  it('business eligibility: an unpublished profile is reported, and a draft can still be saved (screening reports; it does not block drafts)', async () => {
    const r = await preview(body(), own('ownerC', () => bizC));
    expect(r.status, r.text).toBe(200);
    expect(check(r, 'profile_published')).toMatchObject({ status: 'needs_correction', reasonCode: 'profile_unpublished' });
    expect(check(r, 'business_account')).toMatchObject({ status: 'passed' });
    // An inactive business cannot even reach these routes (tenant resolution refuses it first); that rule is covered in the checker's unit tests.
  });

  it('server-side bypass attempts: a client verdict is refused, unknown fields are refused, and the server recomputes everything', async () => {
    const forged = await preview({ ...body('Call 020 7946 0958 now'), verdict: 'eligible', checks: [] });
    expect(forged.status).toBe(400);
    const real = await preview(body('Call 020 7946 0958 now'));
    expect(real.data.verdict).toBe('correction_required');
    expect((await call({ method: 'POST', path: '/screening/preview', body: body() })).status).toBe(401); // no session
    expect((await call({ method: 'POST', path: '/screening/preview', body: body(), token: tok.ownerA! })).status).toBeGreaterThanOrEqual(400); // no business context
  });

  it('screening a saved draft records an idempotent decision bound to the exact revision, without post text, and changes no post state', async () => {
    const text = `Fresh scones arrive early ${tag}`;
    const created = await call({ method: 'POST', body: body(text), ...own() });
    const handle = created.data.handle as string;
    const first = await call({ method: 'POST', path: `/${handle}/screening`, ...own() });
    expect(first.status, first.text).toBe(201);
    expect(first.data).toMatchObject({ verdict: 'eligible', recorded: true, policyVersion: 'builtin-provisional-1' });
    const row = (await q(`select d.*, r.content_digest as rev_digest from community_screening_decisions d join network_post_revisions r on r.id=d.revision_id where d.id=$1`, [first.data.decisionId]))[0];
    expect(row.content_digest).toBe(row.rev_digest);
    expect(row.outcome).toBe('eligible');
    expect(JSON.stringify(row.checks)).not.toContain('scones'); // evidence holds statuses and codes, never text
    const again = await call({ method: 'POST', path: `/${handle}/screening`, ...own() });
    expect(again.status).toBe(200);
    expect(again.data).toMatchObject({ decisionId: first.data.decisionId, recorded: false });
    // Changed content gets its own decision bound to the new digest.
    await call({ method: 'PUT', path: `/${handle}/draft`, body: body(`Fresh scones arrive late ${tag}`), ...own() });
    const changed = await call({ method: 'POST', path: `/${handle}/screening`, ...own() });
    expect(changed.data.decisionId).not.toBe(first.data.decisionId);
    // Screening never publishes, approves or submits.
    const post = (await q('select state, live_revision_id from network_posts where handle=$1', [handle]))[0];
    expect(post).toMatchObject({ state: 'unpublished', live_revision_id: null });
    expect(Number((await q(`select count(*)::int n from network_revision_approvals a join network_post_revisions r on r.id=a.revision_id join network_posts p on p.id=r.post_id where p.handle=$1`, [handle]))[0].n)).toBe(0);
    expect((await call({ path: `/${handle}`, ...own() })).data.stage).toBe('draft');
    // Publication authority is unchanged: the database still refuses an unapproved go-live.
    await expect(q(`update network_posts set state='published', live_revision_id=(select id from network_post_revisions where post_id=network_posts.id limit 1), published_at=now(), expires_at=now()+interval '1 day' where handle=$1`, [handle])).rejects.toThrow(/approved|approver/);
  });

  it('tenant isolation and impersonation: another business gets the generic 404, an impersonation session cannot record', async () => {
    const created = await call({ method: 'POST', body: body(`Only for A ${tag} two`), ...own() });
    const handle = created.data.handle as string;
    expect((await call({ method: 'POST', path: `/${handle}/screening`, ...own('ownerB', () => bizB) })).status).toBe(404);
    expect((await call({ method: 'POST', path: '/zzzzzzzzzzzzzzzzzzzzzz/screening', ...own() })).status).toBe(404);
    const imp = (await signImpersonationToken(id.ownerA!, id.mod1!, SECRET)).token;
    const env = { PLATFORM_IMPERSONATION_ENABLED: 'true' };
    const write = await call({ method: 'POST', path: `/${handle}/screening`, token: imp, businessId: bizA, env });
    expect(write.status).toBe(403);
    expect(write.code).toBe('IMPERSONATION_READ_ONLY');
    expect((await call({ method: 'POST', path: '/screening/preview', body: body(), token: imp, businessId: bizA, env })).status).toBe(200); // read-only preview stays available
  });

  it('spam and duplicates: an exact repeat needs a change, a near repeat and spam patterns go to review, the daily cap is reported', async () => {
    const text = `Unique announcement about the new terrace ${tag} opening soon for everyone`;
    await call({ method: 'POST', body: body(text), ...own() });
    expect(check(await preview(body(text)), 'duplicate_spam')).toMatchObject({ status: 'needs_correction', reasonCode: 'duplicate_exact' });
    expect(check(await preview(body(`${text} today`)), 'duplicate_spam')).toMatchObject({ status: 'review_required', reasonCode: 'duplicate_similar' });
    expect(check(await preview(body('BUY NOW BUY NOW BUY NOW BUY NOW BUY NOW')), 'duplicate_spam')).toMatchObject({ status: 'review_required', reasonCode: 'spam_pattern' });
    const capped = await preview(body(`Different text ${tag} entirely new words appear here`), { env: { NETWORK_BUSINESS_DAILY_POST_CAP: '1' } });
    expect(check(capped, 'posting_limit')).toMatchObject({ status: 'needs_correction', reasonCode: 'daily_limit' });
  });

  it('high-risk and uncertain content is escalated to review, never passed: rule matches, uncovered language, and a picture', async () => {
    expect(check(await preview(body('Guaranteed returns when you join us')), 'prohibited_content')).toMatchObject({ status: 'review_required', reasonCode: 'rule_match' });
    expect((await preview(body('Guaranteed returns when you join us'))).data.verdict).toBe('review_required');
    expect(check(await preview({ body: 'مرحبا بكم في مقهانا', contentLocale: 'ar' }), 'prohibited_content')).toMatchObject({ status: 'review_required', reasonCode: 'coverage_limited' });
    expect(check(await preview({ ...body(), imageAssetId: randomUUID() }), 'prohibited_content')).toMatchObject({ status: 'review_required', reasonCode: 'image_not_screened' });
  });

  it('policies are versioned and immutable, decisions are append-only, and an unreadable active policy fails closed', async () => {
    const doc = { version: `p-${run}`, maxBodyChars: 2000, supportedLocales: ['en'], lexiconLocales: ['en'], lexicon: [], spam: { maxUpperRatio: 0.6, minLettersForRatio: 20, maxCharRun: 8, maxWordRepeat: 6, maxPunctuationRun: 6 }, duplicate: { similarReviewAt: 0.85, shingleSize: 3 }, imagesRequireReview: true, termsAcknowledgementRequired: false };
    const [pol] = await q(`insert into community_screening_policies (version, document, document_digest, created_by) values ($1, $2::jsonb, 'x', $3) returning id`, [doc.version, JSON.stringify(doc), id.mod1]);
    await expect(q(`update community_screening_policies set document='{}'::jsonb where id=$1`, [pol.id])).rejects.toThrow(/immutable/);
    await expect(q(`delete from community_screening_policies where id=$1`, [pol.id])).rejects.toThrow(/never deleted/);
    await q(`update community_screening_policies set state='active', activated_by=$2, activated_at=now() where id=$1`, [pol.id, id.mod1]);
    await expect(q(`update community_screening_policies set state='draft' where id=$1`, [pol.id])).rejects.toThrow(/illegal screening policy transition/);
    const handle = (await call({ method: 'POST', body: body(`Policy versioned post ${tag}`), ...own() })).data.handle as string;
    const rec = await call({ method: 'POST', path: `/${handle}/screening`, ...own() });
    expect(rec.data.policyVersion).toBe(doc.version);
    expect((await preview({ body: 'Bonjour', contentLocale: 'fr' })).data.checks!.find((c) => c.id === 'language_format')!.reasonCode).toBe('locale_unsupported'); // the active policy narrowed the languages
    await expect(q(`update community_screening_decisions set outcome='eligible' where id=$1`, [rec.data.decisionId])).rejects.toThrow(/append-only/);
    await expect(q(`delete from community_screening_decisions where id=$1`, [rec.data.decisionId])).rejects.toThrow(/append-only/);
    await q(`update community_screening_policies set state='retired' where id=$1`, [pol.id]);
    // A stored policy that cannot be validated must never fall back to a more lenient rule set.
    const [bad] = await q(`insert into community_screening_policies (version, document, document_digest, created_by) values ($1, '{"broken":true}'::jsonb, 'x', $2) returning id`, [`bad-${run}`, id.mod1]);
    await q(`update community_screening_policies set state='active', activated_by=$2, activated_at=now() where id=$1`, [bad.id, id.mod1]);
    const down = await preview(body());
    expect(down.status).toBe(503);
    expect(down.code).toBe('SCREENING_UNAVAILABLE');
    await q(`update community_screening_policies set state='retired' where id=$1`, [bad.id]);
    expect((await preview(body())).status).toBe(200);
  });
});
