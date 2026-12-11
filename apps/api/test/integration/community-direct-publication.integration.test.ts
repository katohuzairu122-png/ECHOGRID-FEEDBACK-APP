import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import { BUILTIN_PUBLICATION_PARAMETERS, computeEnforcementLevel } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { networkBusinessPostRoutes } from '../../src/network/network-business-post.routes';
import { NetworkPostService } from '../../src/network/network-post.service';
import { CommunityPublicationService } from '../../src/network/community-publication.service';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { CommunityPostingTermsService } from '../../src/network/community-posting-terms.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';

/**
 * COMMUNITY-SCREEN-01E against real PostgreSQL (migration 0160): direct publication through the real routes, plus direct-SQL bypass attempts against the
 * database guards. The control and the bundle are both required; every failed or unknown fact routes to a platform approver.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'network-business-posts-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/network/business-posts', networkBusinessPostRoutes);
app.onError(errorHandler);

type Call = { method?: string; path?: string; token?: string; businessId?: string; body?: unknown; env?: Record<string, unknown> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; text: string; data: any; code: string | undefined };
async function call(c: Call): Promise<Res> {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json' });
  if (c.token) headers.set('Authorization', `Bearer ${c.token}`);
  if (c.businessId) headers.set('X-Business-Id', c.businessId);
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) },
    COMMUNITY_SCREENING_ENABLED: 'true', NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', COMMUNITY_DIRECT_PUBLICATION_ENABLED: 'true',
    NETWORK_BUSINESS_DAILY_POST_CAP: '60', ...c.env,
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/network/business-posts${c.path ?? ''}`,
    { method: c.method ?? 'GET', headers, ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  let json: { data?: unknown; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain */ }
  return { status: res.status, text, data: json.data ?? {}, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('community direct publication (real HTTP, real PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const letters = (s: string) => s.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const tag = letters(run);
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  const biz: Record<string, string> = {};
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const text = () => `A calm note about our counter ${tag} ${letters(randomUUID().slice(0, 8))}.`;
  const own = (k: string) => ({ token: tok[`owner${k}`]!, businessId: biz[k]! });
  const rev = async (handle: string) => (await q(`select r.* from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 order by revision_no desc limit 1`, [handle]))[0];
  const post = async (handle: string) => (await q('select * from network_posts where handle=$1', [handle]))[0];
  const decisionFor = async (revisionId: string) => (await q('select * from community_publication_decisions where revision_id=$1', [revisionId]))[0];
  async function submit(k: string, body = text(), locale = 'en', env?: Record<string, unknown>) {
    const created = await call({ method: 'POST', body: { body, contentLocale: locale }, ...own(k) });
    expect(created.status, created.text).toBe(201);
    const handle = created.data.handle as string;
    const r = await call({ method: 'POST', path: `/${handle}/submit`, ...own(k), ...(env ? { env } : {}) });
    return { handle, res: r };
  }
  const NEXT: Record<string, Record<string, string>> = {
    unverified: { verified: 'pending', under_review: 'pending' }, pending: { verified: 'under_review', under_review: 'under_review' },
    under_review: { verified: 'verified' }, restricted: { verified: 'under_review', under_review: 'under_review' }, verified: { restricted: 'restricted', under_review: 'under_review' },
  };
  /** Walks the verification state machine (its guard allows only reviewed transitions). */
  async function setVerification(b: string, target: string) {
    await q('insert into business_verifications(business_id) values($1) on conflict do nothing', [b]);
    for (let i = 0; i < 6; i++) {
      const cur = (await q('select state from business_verifications where business_id=$1', [b]))[0].state as string;
      if (cur === target) return;
      const step = NEXT[cur]![target]!;
      await q(`update business_verifications set state=$2, version=version+1, verified_at = case when $2='verified' then now() else verified_at end,
        expires_at = case when $2='verified' then now() + interval '200 days' else expires_at end where business_id=$1`, [b, step]);
    }
  }
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  async function makeBundle(version: string, overrides: Record<string, unknown> = {}) {
    const parameters = { ...BUILTIN_PUBLICATION_PARAMETERS, rulesVersion: `elig-${version}`, ...overrides };
    const row = (await q(`insert into publication_policy_bundles(version, content_policy_version, screening_rules_version, eligibility_rules_version, parameters, parameters_digest, created_by)
      values ($1,'csp-test','builtin-provisional-1',$2,$3,$4,$5) returning id`, [version, `elig-${version}`, JSON.stringify(parameters), sha(JSON.stringify(parameters)), id.mod1]))[0];
    return row.id as string;
  }
  const activate = (bundleId: string) => q(`update publication_policy_bundles set state='active', activated_by=$2, activated_at=now(), owner_approval_reference='TEST-OWNER-REF', counsel_review_reference='TEST-COUNSEL-REF' where id=$1`, [bundleId, id.mod1]);
  const retire = (bundleId: string) => q(`update publication_policy_bundles set state='retired' where id=$1`, [bundleId]);

  async function publishProfile(b: string, owner: string, reviewer: string) {
    const profiles = new BusinessProfileService(buildDb(client));
    const catalog = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (catalog) await q('update businesses set category_id=$2 where id=$1', [b, catalog]);
    const draft = await profiles.saveDraft(b, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example',
      translations: [{ locale: 'en', displayName: `Cafe ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(b, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
  }

  let bundleA = '';
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    const admin = createRepositories(buildDb(client));
    const user = async (label: string) => (await admin.users.create({ email: `dp-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active' })).id;
    const keys = ['A', 'B', 'L1', 'L2', 'Z'];
    for (const k of keys) id[`owner${k}`] = await user(`owner${k}`);
    id.mod1 = await user('mod1'); id.mod2 = await user('mod2');
    const provisioning = new RoleProvisioningService(admin);
    for (const k of keys) {
      biz[k] = (await admin.businesses.create({ name: `Direct ${k}`, slug: `dp-${k.toLowerCase()}-${run}` })).id;
      const roles = await provisioning.seedDefaultRoles(biz[k]!, id[`owner${k}`]!);
      await admin.userBusinessRoles.grant({ userId: id[`owner${k}`]!, businessId: biz[k]!, branchId: null, roleId: roles.Owner, createdBy: id[`owner${k}`]! });
      tok[`owner${k}`] = await signAccessToken(id[`owner${k}`]!, SECRET);
      await publishProfile(biz[k]!, id[`owner${k}`]!, id.mod1!);
      if (k !== 'Z') await setVerification(biz[k]!, 'verified');
    }
    await q(`update publication_policy_bundles set state='retired' where state='active'`);
  });
  afterAll(async () => { await q(`update publication_policy_bundles set state='retired' where state='active'`).catch(() => {}); await client?.end(); });

  /* ---------- control and bundle ---------- */
  it('control closed (default): a submitted post waits for a platform approver and nothing is decided', async () => {
    const { handle, res } = await submit('A', text(), 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined });
    expect(res.status, res.text).toBe(200);
    expect(res.data.stage).toBe('awaiting_review');
    expect((await rev(handle)).status).toBe('submitted');
    expect(await decisionFor((await rev(handle)).id)).toBeUndefined();
    const exact = await submit('A', text(), 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: 'TRUE' }); // exact "true" only
    expect(exact.res.data.stage).toBe('awaiting_review');
  });

  it('control open but NO active bundle: routed to review with policy_inactive, decision recorded without a bundle', async () => {
    const { handle, res } = await submit('A');
    expect(res.data.stage).toBe('awaiting_review');
    const d = await decisionFor((await rev(handle)).id);
    expect(d).toMatchObject({ outcome: 'route_to_review', bundle_id: null });
    expect(d.reasons).toContain('policy_inactive');
    // COMMUNITY-SCREEN-WEB-01: the author's view carries the server's decision (codes only) so the screen can show it without deciding anything
    const view = await call({ path: `/${handle}`, ...own('A') });
    expect(view.data.publication).toEqual({ outcome: 'route_to_review', reasons: expect.arrayContaining(['policy_inactive']) });
    expect(JSON.stringify(view.data.publication)).not.toContain(tag);
  });

  /* ---------- the happy path and each rule failing alone ---------- */
  it('rules that route to review, one at a time (bundle active, control on)', async () => {
    bundleA = await makeBundle(`a-${run}`);
    await activate(bundleA);
    const reasonsOf = async (handle: string) => (await decisionFor((await rev(handle)).id)).reasons as string[];

    // restricted subject (RT-06 offer), and wording in another category
    let s = await submit('A', `Win a free gift at our counter ${tag} ${letters(randomUUID().slice(0, 6))}`);
    expect(s.res.data.stage).toBe('awaiting_review'); expect(await reasonsOf(s.handle)).toContain('restricted_subject');
    s = await submit('A', `Better than our competitors, honestly ${tag} ${letters(randomUUID().slice(0, 6))}`);
    expect(await reasonsOf(s.handle)).toContain('restricted_subject');
    // a language the rule set does not cover
    s = await submit('A', `مرحبا بكم في مقهانا ${tag} ${letters(randomUUID().slice(0, 6))}`, 'ar');
    expect(s.res.data.stage).toBe('awaiting_review'); expect(await reasonsOf(s.handle)).toContain('language_not_covered');
    // verification missing, expired, restricted
    await q('delete from business_verifications where false'); // (the table guard forbids deletes; a business with no row is covered by biz Z below)
    await q(`update business_verifications set expires_at = now() - interval '1 day' where business_id=$1`, [biz.A]);
    s = await submit('A'); expect(await reasonsOf(s.handle)).toContain('verification_expired');
    await q(`update business_verifications set expires_at = now() + interval '200 days' where business_id=$1`, [biz.A]);
    await setVerification(biz.A!, 'restricted');
    s = await submit('A'); expect(await reasonsOf(s.handle)).toContain('not_verified');
    await setVerification(biz.A!, 'verified');
    // resubmission after a rejection of the same post
    const first = await submit('A', undefined, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined });
    await new NetworkPostService(buildDb(client)).reject((await rev(first.handle)).id, id.mod1!, 'competitor_disparagement');
    const again = await call({ method: 'PUT', path: `/${first.handle}/draft`, body: { body: text(), contentLocale: 'en' }, ...own('A') });
    expect(again.status, again.text).toBe(200);
    const re = await call({ method: 'POST', path: `/${first.handle}/submit`, ...own('A') });
    expect(re.data.stage).toBe('awaiting_review'); expect(await reasonsOf(first.handle)).toContain('resubmission_after_rejection');
  });

  it('an eligible post publishes directly: evidence recorded, no human decider, no post text in the decision', async () => {
    const body = text();
    const { handle, res } = await submit('A', body);
    expect(res.status, res.text).toBe(200);
    expect(res.data.stage).toBe('live');
    const r = await rev(handle); const p = await post(handle);
    expect(r).toMatchObject({ status: 'approved', decision_basis: 'direct_publication', decided_by: null });
    expect(p).toMatchObject({ state: 'published', live_revision_id: r.id });
    expect(p.expires_at).not.toBeNull();
    const d = await decisionFor(r.id);
    expect(d).toMatchObject({ outcome: 'publish_direct', bundle_id: bundleA, content_digest: r.content_digest, decided_by: id.ownerA });
    expect(r.publication_decision_id).toBe(d.id);
    expect(JSON.stringify(d.snapshot)).not.toContain(body.slice(0, 20));
    expect(d.snapshot).toMatchObject({ verification: 'verified', enforcementLevel: 0, bundleVersion: `a-${run}` });
    expect(d.snapshot_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Number((await q('select count(*)::int n from network_revision_approvals where revision_id=$1', [r.id]))[0].n)).toBe(0);
  });

  it('volume limit: the third direct post within 24 hours is routed to review (2 per 24 hours by default)', async () => {
    const second = await submit('A'); expect(second.res.data.stage).toBe('live');
    const third = await submit('A'); expect(third.res.data.stage).toBe('awaiting_review');
    expect((await decisionFor((await rev(third.handle)).id)).reasons).toContain('direct_limit_reached');
  });

  it('a correctable violation aborts the submission with a stable code and leaves the draft a draft', async () => {
    // an exact duplicate of a recent post of the same business: valid to save as a draft, a correction at submission
    const dup = text();
    await submit('B', dup, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined });
    const created = await call({ method: 'POST', body: { body: dup, contentLocale: 'en' }, ...own('B') });
    expect(created.status, created.text).toBe(201);
    const r = await call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own('B') });
    expect(r.status).toBe(422); expect(r.code).toBe('NETWORK_CORRECTION_REQUIRED');
    expect((await rev(created.data.handle)).status).toBe('draft');
  });

  it('enforcement: level 1 (3 points) and level 2 (S1 removal) route to review and name the reason', async () => {
    const svc = new CommunityPublicationService(buildDb(client), { enabled: true });
    const seed = await submit('L1', undefined, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined });
    const seedRev = await rev(seed.handle);
    for (let i = 0; i < 3; i++) await svc.record({ businessId: biz.L1!, kind: 'pre_publication_rejection', reasonCode: 'competitor_disparagement', postId: seedRev.post_id, revisionId: seedRev.id, recordedBy: id.mod1! });
    const l1 = await submit('L1');
    expect(l1.res.data.stage).toBe('awaiting_review');
    const d1 = await decisionFor((await rev(l1.handle)).id);
    expect(d1.reasons).toContain('enforcement_level_l1'); expect(d1.snapshot.enforcementLevel).toBe(1);
    const seed2 = await submit('L2', undefined, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined });
    const seed2Rev = await rev(seed2.handle);
    await svc.record({ businessId: biz.L2!, kind: 'post_removal', reasonCode: 'threats', postId: seed2Rev.post_id, revisionId: seed2Rev.id, recordedBy: id.mod1! });
    const l2 = await submit('L2');
    const d2 = await decisionFor((await rev(l2.handle)).id);
    expect(d2.reasons).toEqual(expect.arrayContaining(['enforcement_level_l1', 'publishing_suspended'])); expect(d2.snapshot.enforcementLevel).toBe(2);
  });

  it('terms: when the bundle requires acknowledgement, no published Community Standards or no acknowledgement routes to review; recording then allows it', async () => {
    await retire(bundleA);
    const bundleT = await makeBundle(`t-${run}`, { termsAcknowledgementRequired: true });
    await activate(bundleT);
    const missingRow = await submit('Z');
    expect((await decisionFor((await rev(missingRow.handle)).id)).reasons).toContain('not_verified'); // no verification record at all reads as not verified
    await setVerification(biz.Z!, 'verified');
    const noDoc = await submit('Z');
    expect(noDoc.res.data.stage).toBe('awaiting_review');
    expect((await decisionFor((await rev(noDoc.handle)).id)).reasons).toContain('facts_unknown');
    const legal = new LegalDocumentService(buildDb(client));
    const v = await legal.createDraft(id.ownerA!, { slug: 'community-standards', locale: 'en', jurisdiction: 'GLOBAL', title: 'SYNTHETIC TEST FIXTURE', body: `SYNTHETIC FIXTURE — NOT LEGALLY APPROVED ${run}` });
    await legal.submit(v.id, id.ownerA!); await legal.approve(v.id, id.mod1!, 'synthetic-ref'); await legal.publish(v.id, id.mod2!, '2027-01-01');
    const ver = v.id;
    const terms = new CommunityPostingTermsService(buildDb(client));
    expect(await terms.hasAcknowledgedCurrent(biz.Z!)).toBe(false);
    const notAcked = await submit('Z');
    expect((await decisionFor((await rev(notAcked.handle)).id)).reasons).toContain('terms_not_acknowledged');
    await expect(terms.acknowledge({ businessId: biz.Z!, userId: id.ownerZ!, versionId: randomUUID() })).rejects.toMatchObject({ code: 'COMMUNITY_TERMS_STALE' });
    expect(await terms.acknowledge({ businessId: biz.Z!, userId: id.ownerZ!, versionId: ver })).toBe(true);
    expect(await terms.acknowledge({ businessId: biz.Z!, userId: id.ownerZ!, versionId: ver })).toBe(false); // idempotent
    expect(await terms.hasAcknowledgedCurrent(biz.Z!)).toBe(true);
    const acked = await submit('Z');
    expect(acked.res.data.stage).toBe('live');
    await expect(q('update business_posting_acknowledgements set locale=$1', ['fr'])).rejects.toThrow(/append-only/);
    await retire(bundleT);
    bundleA = await makeBundle(`a2-${run}`); await activate(bundleA);
  });

  /* ---------- the database guards, attacked directly ---------- */
  describe('bypass attempts against the database guards', () => {
    const submittedRevision = async (k = 'B') => { const s = await submit(k, undefined, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined }); return { ...s, r: await rev(s.handle) }; };
    const approveDirect = (revisionId: string, decisionId: string | null) =>
      q(`update network_post_revisions set status='approved', decided_at=now(), decision_basis='direct_publication', publication_decision_id=$2 where id=$1`, [revisionId, decisionId]);
    const insertDecision = (r: { id: string; content_digest: string }, biz_: string, outcome: string, expires = "now() + interval '5 minutes'", bundle: string | null = bundleA) =>
      q(`insert into community_publication_decisions(business_id, revision_id, content_digest, bundle_id, outcome, reasons, snapshot, snapshot_hash, decided_by, expires_at)
         values ($1,$2,$3,$4,$5,'[]','{}',$6,$7, ${expires}) returning id`, [biz_, r.id, r.content_digest, bundle, outcome, sha('x'), id.ownerB]);

    it('no decision, a fabricated decision id and a null decision id are all refused', async () => {
      const { r } = await submittedRevision();
      await expect(approveDirect(r.id, null)).rejects.toThrow(/current publish_direct decision|network_rev_direct_evidence/);
      await expect(approveDirect(r.id, randomUUID())).rejects.toThrow(/current publish_direct decision|foreign key|publication_decision_id_fk/);
      await expect(q(`update network_post_revisions set status='approved', decided_at=now() where id=$1`, [r.id])).rejects.toThrow(/network_rev_decision_evidence/);
    });
    it('a route_to_review decision cannot authorise go-live', async () => {
      const { r } = await submittedRevision();
      const d = (await insertDecision(r, biz.B!, 'route_to_review'))[0];
      await expect(approveDirect(r.id, d.id)).rejects.toThrow(/current publish_direct decision/);
    });
    it('an expired decision cannot authorise go-live', async () => {
      const { r } = await submittedRevision();
      const d = (await insertDecision(r, biz.B!, 'publish_direct', "now() - interval '1 minute'"))[0];
      await expect(approveDirect(r.id, d.id)).rejects.toThrow(/current publish_direct decision/);
    });
    it('a decision for a different digest, a different business or no bundle cannot even be recorded', async () => {
      const { r } = await submittedRevision();
      await expect(insertDecision({ id: r.id, content_digest: sha('stale') }, biz.B!, 'publish_direct')).rejects.toThrow(/must match its revision, digest and business/);
      await expect(insertDecision(r, biz.A!, 'publish_direct')).rejects.toThrow(/must match its revision, digest and business/);
      await expect(insertDecision(r, biz.B!, 'publish_direct', "now() + interval '5 minutes'", null)).rejects.toThrow(/needs the active bundle|direct_needs_bundle/);
    });
    it('a decision cannot be used for another revision, and a decision cannot be recorded twice for one revision', async () => {
      const a = await submittedRevision(); const b = await submittedRevision();
      const d = (await insertDecision(a.r, biz.B!, 'publish_direct'))[0];
      await expect(approveDirect(b.r.id, d.id)).rejects.toThrow(/current publish_direct decision/);
      await expect(insertDecision(a.r, biz.B!, 'publish_direct')).rejects.toThrow(/idem_uq|duplicate key/);
    });
    it('official content can never use the direct path', async () => {
      const handle = `OF${letters(randomUUID().replace(/-/g, '')).slice(0, 20)}`;
      const p = (await q(`insert into network_posts(handle, content_class, author_user_id) values ($1,'official',$2) returning id`, [handle, id.ownerB]))[0];
      const dig = sha(handle);
      const r = (await q(`insert into network_post_revisions(post_id, revision_no, body, content_locale, content_digest, status, created_by, submitted_at)
        values ($1,1,'official text','en',$2,'submitted',$3,now()) returning id, content_digest`, [p.id, dig, id.ownerB]))[0];
      await expect(insertDecision(r, biz.B!, 'publish_direct')).rejects.toThrow(/must match its revision, digest and business/);
    });
    it('human approval is unchanged: an approver publishes a routed post and the basis stays human', async () => {
      const { handle, r } = await submittedRevision();
      const svc = new NetworkPostService(buildDb(client));
      await expect(svc.approve(r.id, id.ownerB!)).rejects.toMatchObject({ code: 'NETWORK_SELF_APPROVAL' });
      const out = await svc.approve(r.id, id.mod1!);
      expect(out.status).toBe('published');
      expect(await rev(handle)).toMatchObject({ status: 'approved', decision_basis: 'human', decided_by: id.mod1, publication_decision_id: null });
    });
    it('a valid, current decision publishes at the database level; lifting a suspension later does not need the window', async () => {
      const { handle, r } = await submittedRevision();
      const d = (await insertDecision(r, biz.B!, 'publish_direct', "now() + interval '3 seconds'"))[0];
      await approveDirect(r.id, d.id);
      await q(`update network_posts set state='published', live_revision_id=$2, published_at=now(), expires_at=now()+interval '30 days', state_changed_at=now() where id=$1`, [r.post_id, r.id]);
      expect((await post(handle)).state).toBe('published');
      const svc = new NetworkPostService(buildDb(client));
      await svc.suspend(r.post_id, id.mod1!, 'misleading_claim');
      await new Promise((resolve) => setTimeout(resolve, 3500));
      await svc.lift(r.post_id); // the decision window has passed; lifting the same live revision is a human act and is not blocked
      expect((await post(handle)).state).toBe('published');
      // but a fresh go-live of a DIFFERENT revision cannot lean on the expired decision
      const next = await submittedRevision(); const d2 = (await insertDecision(next.r, biz.B!, 'publish_direct', "now() + interval '1 second'"))[0];
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await expect(approveDirect(next.r.id, d2.id)).rejects.toThrow(/current publish_direct decision/);
    });
    it('a decision whose bundle was retired no longer authorises go-live', async () => {
      const { r } = await submittedRevision();
      const d = (await insertDecision(r, biz.B!, 'publish_direct'))[0];
      await retire(bundleA);
      await expect(approveDirect(r.id, d.id)).rejects.toThrow(/current publish_direct decision/);
      bundleA = await makeBundle(`a3-${run}`); await activate(bundleA);
    });
  });

  /* ---------- integrity of the new tables ---------- */
  it('decisions, ledger and acknowledgements are append-only; bundles are immutable and have one active', async () => {
    const dec = (await q('select id from community_publication_decisions limit 1'))[0];
    await expect(q('update community_publication_decisions set outcome=$1 where id=$2', ['publish_direct', dec.id])).rejects.toThrow(/append-only/);
    await expect(q('delete from community_publication_decisions where id=$1', [dec.id])).rejects.toThrow(/append-only/);
    const led = (await q('select id from community_enforcement_actions limit 1'))[0];
    await expect(q('update community_enforcement_actions set severity=$1 where id=$2', ['S3', led.id])).rejects.toThrow(/append-only/);
    await expect(q('delete from community_enforcement_actions where id=$1', [led.id])).rejects.toThrow(/append-only/);
    for (const t of ['community_publication_decisions', 'community_enforcement_actions', 'business_posting_acknowledgements', 'publication_policy_bundles']) {
      await expect(q(`truncate ${t} cascade`)).rejects.toThrow(/truncate|TRUNCATE/i);
    }
    await expect(q(`update publication_policy_bundles set parameters='{}'::jsonb where id=$1`, [bundleA])).rejects.toThrow(/immutable/);
    await expect(q(`delete from publication_policy_bundles where id=$1`, [bundleA])).rejects.toThrow(/never deleted/);
    const other = await makeBundle(`dup-${run}`);
    await expect(activate(other)).rejects.toThrow(/one_active_uq|duplicate key/);
    await expect(q(`update publication_policy_bundles set state='active', activated_by=$2, activated_at=now() where id=$1`, [other, id.mod1])).rejects.toThrow();
    await retire(other);
    await expect(q(`update publication_policy_bundles set state='draft' where id=$1`, [other])).rejects.toThrow(/illegal bundle transition/);
  });

  it('the enforcement ledger records business rejections and removals, levels are computed, and a void reverses', async () => {
    const svc = new CommunityPublicationService(buildDb(client), { enabled: false });
    const before = (await svc.ledger(biz.B!)).length;
    const { handle, r } = await (async () => { const s = await submit('B', undefined, 'en', { COMMUNITY_DIRECT_PUBLICATION_ENABLED: undefined }); return { handle: s.handle, r: await rev(s.handle) }; })();
    await new NetworkPostService(buildDb(client)).reject(r.id, id.mod1!, 'threats');
    const events = await svc.ledger(biz.B!);
    expect(events.length).toBe(before + 1);
    const added = events.find((e) => e.kind === 'pre_publication_rejection' && e.severity === 'S1')!;
    expect(added).toBeTruthy();
    const withEvent = computeEnforcementLevel(events, new Date()); // this business also had a post removed earlier in the file, so S1 plus another event is level 2
    expect(withEvent.counted).toContain(added.id); expect(withEvent.level).toBe(2);
    await svc.void({ businessId: biz.B!, actionId: added.id, recordedBy: id.mod2! });
    const after = await svc.ledger(biz.B!);
    const voided = computeEnforcementLevel(after, new Date());
    expect(voided.counted).not.toContain(added.id); expect(voided.level).toBeLessThan(2);
    await expect(svc.void({ businessId: biz.B!, actionId: added.id, recordedBy: id.mod2! })).rejects.toThrow(/Failed query/); // one reversal per event (unique index)
    // tenant integrity: another business cannot void this business's action, nor cite its post or revision
    await expect(svc.void({ businessId: biz.A!, actionId: added.id, recordedBy: id.mod2! })).rejects.toThrow(/Failed query/);
    await expect(q(`insert into community_enforcement_actions(business_id, kind, severity, post_id, recorded_by) values ($1,'post_removal','S3',$2,$3)`, [biz.A, r.post_id, id.mod1])).rejects.toThrow(/post of the same business/);
    await expect(q(`insert into community_enforcement_actions(business_id, kind, severity, revision_id, recorded_by) values ($1,'post_removal','S3',$2,$3)`, [biz.A, r.id, id.mod1])).rejects.toThrow(/revision of the same business/);
    void handle;
  });

  it('cross-tenant: another business cannot submit this business\'s post, and the response never carries the decision', async () => {
    const created = await call({ method: 'POST', body: { body: text(), contentLocale: 'en' }, ...own('Z') });
    const r = await call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own('B') });
    expect(r.status).toBe(404);
    const ok = await call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own('Z') });
    expect(JSON.stringify(ok.data)).not.toMatch(/decision|snapshot|bundle/i);
  });

  it('a double submit is idempotent: exactly one decision exists and the second call is refused', async () => {
    const created = await call({ method: 'POST', body: { body: text(), contentLocale: 'en' }, ...own('L1') });
    const [one, two] = await Promise.all([
      call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own('L1') }),
      call({ method: 'POST', path: `/${created.data.handle}/submit`, ...own('L1') }),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    expect(Number((await q('select count(*)::int n from community_publication_decisions d join network_post_revisions r on r.id=d.revision_id join network_posts p on p.id=r.post_id where p.handle=$1', [created.data.handle]))[0].n)).toBe(1);
  });
});
