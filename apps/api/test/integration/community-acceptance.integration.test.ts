import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCommentsService } from '../../src/community/community-comments.service';
import { CommunityLikesService } from '../../src/community/community-likes.service';
import { CommunityResharesService } from '../../src/community/community-reshares.service';
import { CommunityReportsService } from '../../src/community/community-reports.service';
import { CommunityNotificationsService } from '../../src/community/community-notifications.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

type QueueRow = { revision_id: string; handle: string };
const N = 8;

/**
 * COM-LIVE-14/23 integrated acceptance: one story across every customer-facing capability with synthetic accounts, then adversarial and concurrent use.
 * Each actor has its OWN database connection, so the concurrency below is real, not queued behind one client.
 */
describe.skipIf(!process.env.DATABASE_URL)('Integrated social acceptance (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  const clients: Client[] = [];
  let admin: Client; let moderator: string; let post: string; let author: string; let postId: string;
  const actors: Array<{ id: string; social: CommunityProfilesService; likes: CommunityLikesService; comments: CommunityCommentsService; shares: CommunityResharesService; reports: CommunityReportsService; inbox: CommunityNotificationsService; feed: ReturnType<typeof createNetworkFeedSource> }> = [];
  let posts: CommunityCustomerPostsService; let authorInbox: CommunityNotificationsService; let authorSocial: CommunityProfilesService;
  const connect = async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); clients.push(c); return c; };
  const count = async (sql: string, v: unknown[]) => Number((await admin.query(sql, v)).rows[0].n);

  beforeAll(async () => {
    admin = await connect();
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`acc-${run}@example.test`])).rows[0].id;
    const mk = async (name: string) => {
      const id = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id as string;
      await new CommunityProfilesService(buildDb(admin) as never).upsertOwn(id, { displayName: `${name} ${run}`, discoverable: true });
      // GCLAP-01E: the global community_activity switch is off by default; these acceptance customers opt in so the notification behaviour under test is exercised.
      await admin.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'community_activity', true)", [id]);
      return id;
    };
    author = await mk('author');
    const db = buildDb(admin) as never;
    posts = new CommunityCustomerPostsService(db); authorInbox = new CommunityNotificationsService(db); authorSocial = new CommunityProfilesService(db);
    for (let i = 0; i < N; i += 1) {
      const c = await connect(); const d = buildDb(c) as never;
      actors.push({ id: await mk(`actor${i}`), social: new CommunityProfilesService(d), likes: new CommunityLikesService(d), comments: new CommunityCommentsService(d), shares: new CommunityResharesService(d),
        reports: new CommunityReportsService(d), inbox: new CommunityNotificationsService(d), feed: createNetworkFeedSource(buildDb(c)) });
    }
    post = (await posts.create(author, { kind: 'recommendation', body: `Acceptance ${run}`, contentLocale: 'en' })).handle;
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === post);
    await posts.decide(moderator, rev!.revision_id, { approve: true });
    postId = (await admin.query('select id from community_customer_posts where handle = $1', [post])).rows[0].id;
  });
  afterAll(async () => { await Promise.all(clients.map((c) => c.end())); });

  it('adversarial: a pending or rejected post is invisible, ids cannot be forged, and nobody can act on or address a stranger directly', async () => {
    const hidden = (await posts.create(author, { kind: 'status', body: `Hidden ${run}`, contentLocale: 'en' })).handle;
    const a = actors[0]!;
    await expect(a.likes.like(a.id, hidden)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(a.comments.create(a.id, hidden, { body: 'x' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(a.shares.share(a.id, hidden)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(a.social.follow(a.id, a.id)).rejects.toMatchObject({ code: 'COMMUNITY_SELF_FOLLOW' });
    await expect(a.comments.create(a.id, post, { body: 'x', authorCustomerId: author } as never)).rejects.toThrow();
    const tables = (await admin.query("select table_name from information_schema.tables where table_schema='public' and table_name like 'community\\_%'")).rows.map((r) => r.table_name as string);
    expect(tables.filter((t) => /message|conversation|chat|inbox|dm/i.test(t.replace('community_notifications', '')))).toEqual([]); // no private channel exists
  });

  it('concurrency: parallel follows, likes, comments and shares by many customers give exact counts and exactly one notification per distinct action', async () => {
    await Promise.all(actors.map((a) => a.social.follow(a.id, author)));
    await Promise.all(actors.map((a) => a.likes.like(a.id, post)));
    await Promise.all(actors.flatMap((a) => [a.likes.like(a.id, post), a.likes.like(a.id, post)])); // double-submits
    await Promise.all(actors.map((a) => a.comments.create(a.id, post, { body: `hello from ${a.id.slice(0, 4)}` })));
    await Promise.all(actors.map((a) => a.shares.share(a.id, post)));
    expect(await count('select count(*)::int n from community_customer_follows where followee_id = $1', [author])).toBe(N);
    expect(await count('select count(*)::int n from community_customer_post_likes where post_id = $1', [postId])).toBe(N);
    expect(await count('select count(*)::int n from community_customer_post_comments where post_id = $1', [postId])).toBe(N);
    expect(await count('select count(*)::int n from community_customer_reshares where post_id = $1', [postId])).toBe(N);
    const per = async (kind: string) => count('select count(*)::int n from community_notifications where recipient_id = $1 and kind = $2', [author, kind]);
    expect(await per('new_follower')).toBe(N); expect(await per('post_like')).toBe(N); expect(await per('post_comment')).toBe(N);
    const item = (await actors[0]!.feed.listVisible({ customerId: actors[0]!.id, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.find((i) => i.handle === post && !i.sharedById);
    expect(item).toMatchObject({ likeCount: N, commentCount: N, shareCount: N });
  });

  it('concurrency: a block racing with a like leaves no surviving reaction or visible notification across the block', async () => {
    const a = actors[1]!;
    await Promise.all([authorSocial.block(author, a.id), a.likes.like(a.id, post).catch(() => undefined)]);
    expect(await count('select count(*)::int n from community_customer_post_likes where post_id = $1 and customer_id = $2', [postId, a.id])).toBe(0);
    expect((await authorInbox.list(author, { limit: 50 })).items.some((i) => i.actorId === a.id)).toBe(false);
    await expect(a.comments.create(a.id, post, { body: 'after block' })).rejects.toThrow();
    await authorSocial.unblock(author, a.id);
  });

  it('reports are deduplicated under concurrent double-submit, and the inbox is private to its owner', async () => {
    const a = actors[2]!;
    await Promise.all([1, 2, 3].map(() => a.reports.report(a.id, { kind: 'post', handle: post, reasonCode: 'spam_or_duplicate' })));
    expect(await count('select count(*)::int n from community_content_reports where reporter_customer_id = $1 and post_id = $2', [a.id, postId])).toBe(1);
    const mine = (await a.inbox.list(a.id, { limit: 50 })).items;
    const others = (await actors[3]!.inbox.list(actors[3]!.id, { limit: 50 })).items;
    expect(mine.every((i) => i.kind !== 'new_follower')).toBe(true);
    expect(others.map((i) => i.id).filter((id) => mine.some((m) => m.id === id))).toEqual([]);
  });
});
