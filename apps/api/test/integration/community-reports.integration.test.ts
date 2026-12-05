import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCommentsService } from '../../src/community/community-comments.service';
import { CommunityReportsService } from '../../src/community/community-reports.service';

type K = 'author' | 'ann' | 'bob' | 'cy';
type QueueRow = { revision_id: string; handle: string };
type ReportRow = { report_id: string; handle: string; kind: string; body: string; open_reports: number };

/** COM-LIVE-08: reporting and the moderation queue. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('Reports and moderation queue (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let comments: CommunityCommentsService; let reports: CommunityReportsService;
  let moderator: string; let post: string; let commentHandle: string;
  const c = {} as Record<K, string>;
  const queued = async (handle: string) => ((await reports.queue(100)) as ReportRow[]).filter((r) => r.handle === handle);
  const postState = async (handle: string) => (await admin.query('SELECT state FROM community_customer_posts WHERE handle = $1', [handle])).rows[0].state as string;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); comments = new CommunityCommentsService(db); reports = new CommunityReportsService(db);
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`rp-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'ann', 'bob', 'cy'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: k === 'author' });
    }
    post = (await posts.create(c.author, { kind: 'status', body: `reportable ${run}`, contentLocale: 'en' })).handle;
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === post);
    if (!rev) throw new Error('missing revision');
    await posts.decide(moderator, rev.revision_id, { approve: true });
    commentHandle = (await comments.create(c.ann, post, { body: `rude comment ${run}` })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('only visible content can be reported; own content cannot; unknown handles are generic 404s', async () => {
    await expect(reports.report(c.bob, { kind: 'post', handle: 'A'.repeat(22), reasonCode: 'spam_or_duplicate' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(reports.report(c.author, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' })).rejects.toMatchObject({ code: 'COMMUNITY_SELF_REPORT' });
    await expect(reports.report(c.ann, { kind: 'comment', handle: commentHandle, reasonCode: 'threats' })).rejects.toMatchObject({ code: 'COMMUNITY_SELF_REPORT' });
    await social.block(c.author, c.cy);
    await expect(reports.report(c.cy, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.unblock(c.author, c.cy);
    await expect(reports.report(c.bob, { kind: 'post', handle: post, reasonCode: 'nonsense' as never })).rejects.toThrow();
  });

  it('a repeated or concurrent report by one customer is one open report', async () => {
    await Promise.all(Array.from({ length: 10 }, () => reports.report(c.bob, { kind: 'post', handle: post, reasonCode: 'misleading_claim', note: 'looks wrong' })));
    expect(await queued(post)).toHaveLength(1);
    await reports.report(c.cy, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' });
    const rows = await queued(post);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kind: 'post', body: `reportable ${run}`, open_reports: 2 });
    expect(JSON.stringify(rows)).not.toMatch(/phone|email/i);
  });

  it('dismiss closes one report and leaves the content up', async () => {
    const [first] = await queued(post);
    if (!first) throw new Error('no report');
    await reports.resolve(moderator, first.report_id, 'dismiss');
    expect(await queued(post)).toHaveLength(1);
    expect(await postState(post)).toBe('published');
    await expect(reports.resolve(moderator, first.report_id, 'dismiss')).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await reports.report(c.bob, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' });
    expect(await queued(post)).toHaveLength(2);
  });

  it('removing a reported comment takes it down and closes its reports', async () => {
    await reports.report(c.bob, { kind: 'comment', handle: commentHandle, reasonCode: 'hate_or_harassment' });
    await reports.report(c.cy, { kind: 'comment', handle: commentHandle, reasonCode: 'threats' });
    const [first] = await queued(commentHandle);
    if (!first) throw new Error('no report');
    await reports.resolve(moderator, first.report_id, 'remove');
    expect(await queued(commentHandle)).toHaveLength(0);
    expect((await comments.list(c.bob, post, { limit: 50 })).items.some((i) => i.handle === commentHandle)).toBe(false);
    const rows = (await admin.query("SELECT status, resolution, resolved_by FROM community_content_reports WHERE comment_id = (SELECT id FROM community_customer_post_comments WHERE handle = $1)", [commentHandle])).rows;
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === 'actioned' && r.resolution === 'removed' && r.resolved_by === moderator)).toBe(true);
  });

  it('removing a reported post hides it everywhere and closes every report on it', async () => {
    const [first] = await queued(post);
    if (!first) throw new Error('no report');
    await reports.resolve(moderator, first.report_id, 'remove');
    expect(await postState(post)).toBe('removed');
    expect(await queued(post)).toHaveLength(0);
    await expect(comments.list(c.bob, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(reports.report(c.bob, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });
});
