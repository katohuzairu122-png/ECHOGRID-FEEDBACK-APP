import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { computeEnforcementLevel } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { networkBusinessPostRoutes } from '../../src/network/network-business-post.routes';
import { NetworkPostService } from '../../src/network/network-post.service';
import { CommunityModerationService } from '../../src/network/community-moderation.service';
import { CommunityPublicationService } from '../../src/network/community-publication.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';

/**
 * COMMUNITY-SCREEN-01F/01G against real PostgreSQL (migration 0161): reports, triage, hide pending review, notices, appeals, reviewer separation and the
 * database guards. Nothing here switches on direct publication; posts go live through the existing human approval.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'network-business-posts-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/network/business-posts', networkBusinessPostRoutes);
app.onError(errorHandler);

type Call = { method?: string; path?: string; token: string; businessId: string; body?: unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; text: string; data: any; code: string | undefined };
async function call(c: Call): Promise<Res> {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ 'content-type': 'application/json', Authorization: `Bearer ${c.token}`, 'X-Business-Id': c.businessId });
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) },
    COMMUNITY_SCREENING_ENABLED: 'true', NETWORK_BUSINESS_PUBLISHING_ENABLED: 'true', NETWORK_BUSINESS_DAILY_POST_CAP: '60',
  } as unknown as Bindings;
  const res = await app.request(`/api/v1/network/business-posts${c.path ?? ''}`, { method: c.method ?? 'GET', headers, ...(c.body !== undefined ? { body: JSON.stringify(c.body) } : {}) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await res.text();
  let json: { data?: unknown; error?: { code: string } } = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* plain */ }
  return { status: res.status, text, data: json.data ?? {}, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('community reports, notices and appeals (real HTTP, real PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const letters = (s: string) => s.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
  const tag = letters(run);
  const tok: Record<string, string> = {}; const id: Record<string, string> = {}; const biz: Record<string, string> = {}; const cust: string[] = [];
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const text = () => `A calm note about our counter ${tag} ${letters(randomUUID().slice(0, 8))}.`;
  const own = (k: string) => ({ token: tok[k]!, businessId: biz[k]! });
  let db: ReturnType<typeof buildDb>; let svc: CommunityModerationService; let posts: NetworkPostService;
  const ledgerLevel = async (b: string) => computeEnforcementLevel(await new CommunityPublicationService(db, { enabled: false }).ledger(b), new Date()).level;
  const postRow = async (handle: string) => (await q('select * from network_posts where handle=$1', [handle]))[0];
  const rejects = async (p: Promise<unknown>, rx: RegExp) => { await expect(p).rejects.toThrow(rx); };

  /** A live business post: created and submitted through the real routes, approved by a platform moderator. */
  async function livePost(k: string, body = text()) {
    const created = await call({ method: 'POST', body: { body, contentLocale: 'en' }, ...own(k) });
    expect(created.status, created.text).toBe(201);
    const handle = created.data.handle as string;
    expect((await call({ method: 'POST', path: `/${handle}/submit`, ...own(k) })).status).toBe(200);
    const rev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 order by revision_no desc limit 1`, [handle]))[0];
    const out = await posts.approve(rev.id, id.mod1!);
    expect(out.status).toBe('published');
    return handle;
  }

  async function publishProfile(b: string, owner: string, reviewer: string) {
    const profiles = new BusinessProfileService(buildDb(client));
    const catalog = (await q('select id from business_categories limit 1'))[0]?.id as string | undefined;
    if (catalog) await q('update businesses set category_id=$2 where id=$1', [b, catalog]);
    const draft = await profiles.saveDraft(b, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example', translations: [{ locale: 'en', displayName: `Cafe ${tag}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(b, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest);
  }

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    db = buildDb(client);
    svc = new CommunityModerationService(db); posts = new NetworkPostService(db);
    const admin = createRepositories(db);
    const user = async (label: string) => (await admin.users.create({ email: `cm-${label}-${run}@example.test`, fullName: label, passwordHash: await pbkdf2Hash('unused-password-1', 1000), status: 'active' })).id;
    for (const k of ['A', 'B', 'C']) id[`owner${k}`] = await user(`owner${k}`);
    for (const m of ['mod1', 'mod2', 'mod3']) id[m] = await user(m);
    const provisioning = new RoleProvisioningService(admin);
    for (const k of ['A', 'B', 'C']) {
      biz[k] = (await admin.businesses.create({ name: `Mod ${k}`, slug: `cm-${k.toLowerCase()}-${run}` })).id;
      const roles = await provisioning.seedDefaultRoles(biz[k]!, id[`owner${k}`]!);
      await admin.userBusinessRoles.grant({ userId: id[`owner${k}`]!, businessId: biz[k]!, branchId: null, roleId: roles.Owner, createdBy: id[`owner${k}`]! });
      tok[k] = await signAccessToken(id[`owner${k}`]!, SECRET);
      await publishProfile(biz[k]!, id[`owner${k}`]!, id.mod1!);
    }
    for (let i = 0; i < 4; i++) cust.push((await q(`insert into customers(status, phone, phone_verified_at) values ('active', $1, now()) returning id`, [`+4477${run.replace(/\D/g, '1').padEnd(4, '1').slice(0, 4)}${i}${Math.floor(Math.random() * 1e5)}`]))[0].id);
  });
  afterAll(async () => { await client?.end(); });

  /* ---------- notices written by the existing moderation paths ---------- */
  it('a rejection writes a ledger event and a notice with an appeal deadline, and no post text', async () => {
    const created = await call({ method: 'POST', body: { body: text(), contentLocale: 'en' }, ...own('C') });
    const handle = created.data.handle as string;
    await call({ method: 'POST', path: `/${handle}/submit`, ...own('C') });
    const rev = (await q(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle=$1 order by revision_no desc limit 1`, [handle]))[0];
    await posts.reject(rev.id, id.mod1!, 'spam_or_duplicate');
    const list = await call(own('C').businessId ? { path: '/notices', ...own('C') } : { ...own('C') });
    expect(list.status, list.text).toBe(200);
    const n = (list.data as { kind: string; effectCode: string; appealDeadlineAt: string; postHandle: string }[]).find((x) => x.kind === 'rejection')!;
    expect(n.effectCode).toBe('revision_rejected');
    expect(Date.parse(n.appealDeadlineAt)).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(JSON.stringify(list.data)).not.toContain(tag); // never the post text
    expect(await ledgerLevel(biz.C!)).toBe(0);
  });

  /* ---------- reports ---------- */
  it('a customer report is accepted once; duplicates collapse; an unseen post is a 404; the queue hides the reporter', async () => {
    const handle = await livePost('A');
    expect(await svc.report(cust[0]!, handle, 'spam', 'looks like an advert')).toEqual({ received: true });
    expect(await svc.report(cust[0]!, handle, 'spam', null)).toEqual({ received: true });
    expect(await q('select 1 from business_post_reports where reporter_customer_id=$1', [cust[0]])).toHaveLength(1);
    await svc.report(cust[1]!, handle, 'misleading', null);
    await rejects(svc.report(cust[0]!, 'AAAAAAAAAAAAAAAAAAAAAA', 'spam', null), /Not found/);
    const queue = await svc.reportQueue();
    const row = queue.find((r) => r.postHandle === handle)!;
    expect(row).toMatchObject({ reportCount: 2, urgent: false, postState: 'published' });
    expect(JSON.stringify(queue)).not.toContain(cust[0]!);
    expect(JSON.stringify(queue)).not.toContain('advert');
    const rescreen = await svc.rescreen(handle);
    expect(['eligible', 'review_required', 'correction_required']).toContain(rescreen.verdict);
    // nothing changed by triage reads
    expect((await postRow(handle)).state).toBe('published');
  });

  it('the report rate limit is per customer per day', async () => {
    const handles: string[] = [];
    for (let i = 0; i < 10; i++) handles.push(await livePost('B'));
    for (const h of handles) await svc.report(cust[2]!, h, 'other', null);
    await q(`update business_post_reports set status='dismissed', resolved_at=now(), resolved_by=$2 where reporter_customer_id=$1 and status='open'`, [cust[2], id.mod1]);
    const extra = await livePost('B');
    await rejects(svc.report(cust[2]!, extra, 'spam', null), /many reports/);
  });

  it('a resolved report is immutable and reports are never deleted', async () => {
    const [r] = await q(`select id from business_post_reports where status='dismissed' limit 1`);
    await rejects(q(`update business_post_reports set status='open', resolved_at=null, resolved_by=null where id=$1`, [r.id]), /immutable/);
    await rejects(q('delete from business_post_reports where id=$1', [r.id]), /never deleted/);
    await rejects(q(`insert into business_post_reports(post_id,business_id,reporter_customer_id,reason_code,priority) select id, $2, $3, 'spam','normal' from network_posts where business_id=$1 limit 1`, [biz.A, biz.B, cust[3]]), /stated business/);
  });

  /* ---------- hide pending review, dismiss, confirm ---------- */
  it('hide pending review needs an urgent report, records no enforcement event, and a dismissal restores the post', async () => {
    const handle = await livePost('A');
    await svc.report(cust[0]!, handle, 'spam', null);
    await rejects(svc.hidePendingReview(handle, id.mod1!), /urgent/);
    await svc.report(cust[1]!, handle, 'scam', null);
    const before = (await q('select count(*)::int n from community_enforcement_actions where business_id=$1', [biz.A]))[0].n;
    await svc.hidePendingReview(handle, id.mod1!);
    expect((await postRow(handle)).state).toBe('suspended');
    expect((await q('select count(*)::int n from community_enforcement_actions where business_id=$1', [biz.A]))[0].n).toBe(before);
    expect((await q(`select count(*)::int n from business_post_reports r join network_posts p on p.id=r.post_id where p.handle=$1 and r.hidden_pending_at is not null`, [handle]))[0].n).toBe(1);
    expect((await svc.reportQueue()).find((r) => r.postHandle === handle)).toMatchObject({ urgent: true, hiddenPending: true });
    expect(await svc.dismiss(handle, id.mod2!)).toEqual({ restored: true });
    expect((await postRow(handle)).state).toBe('published');
    await rejects(svc.dismiss(handle, id.mod2!), /no open report/);
  });

  let removedHandle = ''; let removedAction = ''; let removedNotice = '';
  it('a confirmed breach suspends the post, writes the ledger event, the post notice and a level notice, and closes the reports', async () => {
    removedHandle = await livePost('A');
    await svc.report(cust[0]!, removedHandle, 'harassment', null);
    await svc.hidePendingReview(removedHandle, id.mod1!).catch(() => undefined); // harassment is not urgent: refused, post stays live
    expect((await postRow(removedHandle)).state).toBe('published');
    removedAction = (await svc.confirm(removedHandle, id.mod1!, undefined)).actionId;
    expect((await postRow(removedHandle)).state).toBe('suspended');
    expect((await q('select kind, severity, reason_code, recorded_by from community_enforcement_actions where id=$1', [removedAction]))[0]).toMatchObject({ kind: 'post_removal', severity: 'S1', reason_code: 'hate_or_harassment', recorded_by: id.mod1 });
    expect(await ledgerLevel(biz.A!)).toBe(2); // an S1 removal is 6 points (proposed default), which is level 2
    const notices = await q(`select id, kind, effect_code, appeal_deadline_at from community_moderation_notices where action_id=$1 order by kind`, [removedAction]);
    expect(notices.map((n) => n.kind)).toEqual(['level_change', 'post_removal']);
    expect(notices.find((n) => n.kind === 'level_change').effect_code).toBe('level_2');
    removedNotice = notices.find((n) => n.kind === 'post_removal').id;
    expect((await q(`select status from business_post_reports r join network_posts p on p.id=r.post_id where p.handle=$1`, [removedHandle])).map((r) => r.status)).toEqual(['actioned']);
    await rejects(svc.confirm(removedHandle, id.mod1!, undefined), /no open report/);
  });

  it('a report reason of "other" needs a stated policy reason', async () => {
    const handle = await livePost('C');
    await svc.report(cust[3]!, handle, 'other', null);
    await rejects(svc.confirm(handle, id.mod1!, undefined), /listed reason/);
    await rejects(svc.confirm(handle, id.mod1!, 'not_a_reason'), /listed reason/);
    expect((await postRow(handle)).state).toBe('published');
    await svc.dismiss(handle, id.mod1!);
  });

  /* ---------- appeals ---------- */
  it('the business sees its notices and may appeal once; another business cannot; the deadline is enforced', async () => {
    const list = await call({ path: '/notices', ...own('A') });
    expect(list.data.map((n: { kind: string }) => n.kind)).toContain('post_removal');
    expect((await call({ method: 'POST', path: `/notices/${removedNotice}/appeal`, ...own('B'), body: { statement: 'not ours' } })).status).toBe(404);
    expect((await call({ method: 'POST', path: `/notices/${removedNotice}/appeal`, ...own('A'), body: { statement: '' } })).status).toBe(400);
    const filed = await call({ method: 'POST', path: `/notices/${removedNotice}/appeal`, ...own('A'), body: { statement: 'This was a friendly greeting.' } });
    expect(filed.status, filed.text).toBe(201);
    const again = await call({ method: 'POST', path: `/notices/${removedNotice}/appeal`, ...own('A'), body: { statement: 'again' } });
    expect(again.status).toBe(409); expect(again.code).toBe('APPEAL_ALREADY_FILED');
    // a notice past its deadline (inserted directly: notices are append-only) cannot be appealed, by the service or by a direct insert
    const late = (await q(`insert into community_moderation_notices(business_id, kind, action_id, effect_code, appeal_deadline_at, created_by) values ($1,'post_removal',$2,'x', now() - interval '1 day', $3) returning id`, [biz.A, removedAction, id.mod1]))[0].id;
    const lateRes = await call({ method: 'POST', path: `/notices/${late}/appeal`, ...own('A'), body: { statement: 'late' } });
    expect(lateRes.status).toBe(409); expect(lateRes.code).toBe('APPEAL_DEADLINE_PASSED');
    await rejects(q(`insert into community_appeals(business_id, notice_id, action_id, filed_by, statement) values ($1,$2,$3,$4,'late')`, [biz.A, late, removedAction, id.ownerA]), /deadline/);
    // an appeal-outcome notice is not appealable
    const outcome = (await q(`insert into community_moderation_notices(business_id, kind, action_id, effect_code, appeal_deadline_at, created_by) values ($1,'appeal_outcome',$2,'y', now() + interval '5 days', $3) returning id`, [biz.A, removedAction, id.mod1]))[0].id;
    await rejects(q(`insert into community_appeals(business_id, notice_id, action_id, filed_by, statement) values ($1,$2,$3,$4,'x')`, [biz.A, outcome, removedAction, id.ownerA]), /cannot be appealed/);
  });

  it('appeal review: the decider, a non-administrator on an S1, and a second decision are all refused; an administrator may overturn', async () => {
    const [appeal] = await q('select id from community_appeals where action_id=$1', [removedAction]);
    const queue = await svc.appealQueue();
    expect(queue.find((a) => a.id === appeal.id)).toMatchObject({ severity: 'S1', requiredReviewer: 'administrator', postHandle: removedHandle });
    expect(JSON.stringify(queue)).not.toContain(tag);
    // the person who recorded the action cannot decide, even as an administrator
    await rejects(svc.decideAppeal(appeal.id, id.mod1!, true, { outcome: 'upheld', reason: 'we stand by it' }), /cannot review/);
    // an S1 needs a platform administrator
    await rejects(svc.decideAppeal(appeal.id, id.mod2!, false, { outcome: 'overturned', reason: 'ok' }), /administrator/);
    // the first approver of the post cannot decide either (mod1 approved it); the database also refuses a direct insert
    await rejects(q(`insert into community_appeal_decisions(appeal_id, outcome, reviewer_id, reason) values ($1,'upheld',$2,'x')`, [appeal.id, id.mod1]), /reviewer cannot be/);
    expect(await q('select 1 from community_appeal_decisions where appeal_id=$1', [appeal.id])).toHaveLength(0);
    await rejects(svc.decideAppeal(appeal.id, id.mod2!, true, { outcome: 'modified', reason: 'x' }), /replacement/);
    await rejects(svc.decideAppeal(appeal.id, id.mod2!, true, { outcome: 'upheld', reason: 'x', replacementReasonCode: 'spam_or_duplicate' }), /replacement/);

    const r = await svc.decideAppeal(appeal.id, id.mod2!, true, { outcome: 'overturned', reason: 'A friendly greeting; no breach.' });
    expect(r.restoredPost).toBe(true);
    expect((await postRow(removedHandle)).state).toBe('published');
    expect((await q('select kind, voids_action_id, recorded_by from community_enforcement_actions where voids_action_id=$1', [removedAction]))[0]).toMatchObject({ kind: 'voided', recorded_by: id.mod2 });
    expect(await ledgerLevel(biz.A!)).toBe(0); // recomputed from the ledger, nothing stored
    expect((await q(`select effect_code from community_moderation_notices where business_id=$1 and kind='appeal_outcome'`, [biz.A])).map((n) => n.effect_code)).toContain('appeal_overturned_post_restored');
    await rejects(svc.decideAppeal(appeal.id, id.mod3!, true, { outcome: 'upheld', reason: 'x' }), /already decided/);
    expect((await call({ path: '/notices', ...own('A') })).data.find((n: { id: string }) => n.id === removedNotice).appealOutcome).toBe('overturned');
  });

  it('an overturn does not restore a post that no longer passes a fresh screening, or whose live revision changed', async () => {
    const handle = await livePost('B');
    await svc.report(cust[0]!, handle, 'spam', null);
    const { actionId } = await svc.confirm(handle, id.mod1!, 'competitor_disparagement');
    const notice = (await q(`select id from community_moderation_notices where action_id=$1 and kind='post_removal'`, [actionId]))[0].id;
    await call({ method: 'POST', path: `/notices/${notice}/appeal`, ...own('B'), body: { statement: 'please look again' } });
    const [appeal] = await q('select id from community_appeals where action_id=$1', [actionId]);
    // the business is made inactive so a fresh screening cannot be eligible
    await q(`update businesses set status='suspended' where id=$1`, [biz.B]).catch(() => q(`update businesses set status='inactive' where id=$1`, [biz.B]));
    expect((await q('select status from businesses where id=$1', [biz.B]))[0].status).not.toBe('active');
    const r = await svc.decideAppeal(appeal.id, id.mod2!, false, { outcome: 'overturned', reason: 'Not a breach.' });
    expect(r.restoredPost).toBe(false);
    expect((await postRow(handle)).state).toBe('suspended'); // the event is voided, the post waits for a new submission
    expect((await q('select 1 from community_enforcement_actions where voids_action_id=$1', [actionId]))).toHaveLength(1);
    await q(`update businesses set status='active' where id=$1`, [biz.B]);
  });

  it('a modified outcome voids the event, records the replacement as a new appealable decision, and an upheld one changes nothing', async () => {
    const handle = await livePost('C');
    await svc.report(cust[0]!, handle, 'spam', null);
    const { actionId } = await svc.confirm(handle, id.mod1!, 'competitor_disparagement');
    const notice = (await q(`select id from community_moderation_notices where action_id=$1 and kind='post_removal'`, [actionId]))[0].id;
    await call({ method: 'POST', path: `/notices/${notice}/appeal`, ...own('C'), body: { statement: 'it was a fair comparison' } });
    const [appeal] = await q('select id from community_appeals where action_id=$1', [actionId]);
    expect((await svc.decideAppeal(appeal.id, id.mod2!, false, { outcome: 'modified', reason: 'The link, not the wording, was the issue.', replacementReasonCode: 'unsafe_link' })).restoredPost).toBe(false);
    const rows = await q(`select kind, severity, reason_code, voids_action_id from community_enforcement_actions where business_id=$1 and kind <> 'pre_publication_rejection' order by occurred_at, created_at`, [biz.C]);
    expect(rows.map((r) => r.kind).sort()).toEqual(['post_removal', 'post_removal', 'voided']);
    expect(rows.find((r) => r.reason_code === 'unsafe_link')).toMatchObject({ kind: 'post_removal', severity: 'S2' });
    const replacementNotice = (await q(`select id, appeal_deadline_at from community_moderation_notices where effect_code='severity_modified' and business_id=$1`, [biz.C]))[0];
    expect(replacementNotice.appeal_deadline_at).not.toBeNull();
    const second = await call({ method: 'POST', path: `/notices/${replacementNotice.id}/appeal`, ...own('C'), body: { statement: 'still disagree' } });
    expect(second.status, second.text).toBe(201);
    const [a2] = await q('select id from community_appeals where notice_id=$1', [replacementNotice.id]);
    const ledgerBefore = (await q('select count(*)::int n from community_enforcement_actions where business_id=$1', [biz.C]))[0].n;
    await svc.decideAppeal(a2.id, id.mod3!, true, { outcome: 'upheld', reason: 'The unsafe link stands.' });
    expect((await q('select count(*)::int n from community_enforcement_actions where business_id=$1', [biz.C]))[0].n).toBe(ledgerBefore);
  });

  /* ---------- database guards ---------- */
  it('notices, appeals and decisions are append-only; a notice cannot name another business\'s action or post', async () => {
    const [n] = await q('select id from community_moderation_notices limit 1');
    await rejects(q(`update community_moderation_notices set effect_code='z' where id=$1`, [n.id]), /append-only/);
    await rejects(q('delete from community_moderation_notices where id=$1', [n.id]), /append-only/);
    const [a] = await q('select id from community_appeals limit 1');
    await rejects(q(`update community_appeals set statement='z' where id=$1`, [a.id]), /append-only/);
    const [d] = await q('select id from community_appeal_decisions limit 1');
    await rejects(q(`update community_appeal_decisions set reason='z' where id=$1`, [d.id]), /append-only/);
    await rejects(q('truncate community_appeal_decisions'), /./);
    await rejects(q(`insert into community_moderation_notices(business_id, kind, action_id, effect_code, created_by) values ($1,'rejection',$2,'x',$3)`, [biz.B, removedAction, id.mod1]), /same business/);
    await rejects(q(`insert into community_moderation_notices(business_id, kind, post_id, effect_code, created_by) select $1,'rejection',id,'x',$2 from network_posts where business_id=$3 limit 1`, [biz.B, id.mod1, biz.A]), /same business/);
  });
});
