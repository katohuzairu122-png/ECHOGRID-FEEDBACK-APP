import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCommentsService } from '../../src/community/community-comments.service';
import { CommunityLikesService } from '../../src/community/community-likes.service';
import { CommunityNotificationsService } from '../../src/community/community-notifications.service';

type K = 'author' | 'ann' | 'bob' | 'cy';
type QueueRow = { revision_id: string; handle: string };

/** COM-LIVE-24: in-app social notifications. Preferences, blocks, deduplication, moderation outcomes, isolation. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('Social notifications (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let comments: CommunityCommentsService;
  let likes: CommunityLikesService; let inbox: CommunityNotificationsService; let moderator: string; let post: string;
  const c = {} as Record<K, string>;
  const kinds = async (k: K) => (await inbox.list(c[k], { limit: 50 })).items.map((i) => i.kind);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); comments = new CommunityCommentsService(db);
    likes = new CommunityLikesService(db); inbox = new CommunityNotificationsService(db);
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`nt-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'ann', 'bob', 'cy'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: true });
    }
    post = (await posts.create(c.author, { kind: 'status', body: `Hello ${run}`, contentLocale: 'en' })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('a moderation outcome reaches the author and cannot be switched off', async () => {
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === post);
    await expect(inbox.setPreference(c.author, 'moderation_outcome', { enabled: false })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await posts.decide(moderator, rev!.revision_id, { approve: true });
    const [n] = (await inbox.list(c.author)).items;
    expect(n).toMatchObject({ kind: 'moderation_outcome', outcome: 'approved', subjectKind: 'post', subjectHandle: post, actorId: null, read: false });
    expect((await inbox.preferences(c.author)).preferences.find((p) => p.kind === 'moderation_outcome')).toMatchObject({ enabled: true, locked: true });
  });

  it('GCLAP-01E: social kinds are not delivered while the global community_activity switch is off (the default); the moderation outcome above was delivered regardless', async () => {
    await social.follow(c.cy, c.author);
    await likes.like(c.cy, post);
    expect((await kinds('author')).filter((x) => x !== 'moderation_outcome')).toEqual([]);
    // from here on the four fixture customers have opted in to Community activity, as the remaining tests (which exercise delivery itself) assume
    for (const k of ['author', 'ann', 'bob', 'cy'] as const) await admin.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'community_activity', true)", [c[k]]);
  });

  it('follow, like and comment notify once, never the actor, and never twice for the same action', async () => {
    await social.follow(c.ann, c.author); await social.unfollow(c.ann, c.author); await social.follow(c.ann, c.author);
    await likes.like(c.ann, post); await likes.unlike(c.ann, post); await likes.like(c.ann, post);
    const parent = await comments.create(c.ann, post, { body: 'first' });
    await comments.create(c.author, post, { body: 'own comment' }); // actor is the recipient: no notification
    const k = await kinds('author');
    expect(k.filter((x) => x === 'new_follower')).toHaveLength(1);
    expect(k.filter((x) => x === 'post_like')).toHaveLength(1);
    expect(k.filter((x) => x === 'post_comment')).toHaveLength(1);
    await comments.create(c.bob, post, { body: 'reply', parentHandle: parent.handle });
    expect(await kinds('ann')).toContain('comment_reply');
    expect((await kinds('author')).filter((x) => x === 'post_comment')).toHaveLength(2);
    expect(await kinds('cy')).toEqual([]); // nobody else receives anything
  });

  it('read state is private to the recipient; pagination and unread counts work', async () => {
    const all = await inbox.list(c.author, { limit: 2 });
    expect(all.items).toHaveLength(2); expect(all.nextCursor).not.toBeNull();
    const next = await inbox.list(c.author, { limit: 50, cursor: all.nextCursor });
    expect(next.items.map((i) => i.id)).not.toContain(all.items[0]!.id);
    const before = (await inbox.unreadCount(c.author)).unread;
    await expect(inbox.markRead(c.bob, all.items[0]!.id)).rejects.toMatchObject({ code: 'NOT_FOUND' }); // not bob's notification
    await inbox.markRead(c.author, all.items[0]!.id);
    expect((await inbox.unreadCount(c.author)).unread).toBe(before - 1);
    await inbox.markAllRead(c.author);
    expect((await inbox.unreadCount(c.author)).unread).toBe(0);
  });

  it('opt-outs are honoured per kind', async () => {
    await inbox.setPreference(c.author, 'post_like', { enabled: false });
    await likes.like(c.bob, post);
    expect((await kinds('author')).filter((x) => x === 'post_like')).toHaveLength(1); // only ann's, from before the opt-out
    await inbox.setPreference(c.author, 'post_like', { enabled: true });
    await likes.like(c.cy, post);
    expect((await kinds('author')).filter((x) => x === 'post_like')).toHaveLength(2);
  });

  it('blocks stop new notifications and silence existing ones, in both directions', async () => {
    await social.block(c.author, c.cy); // author blocks cy; cy's like is retracted and cy's notification is hidden
    expect((await inbox.list(c.author, { limit: 50 })).items.some((i) => i.actorId === c.cy)).toBe(false);
    await expect(comments.create(c.cy, post, { body: 'blocked' })).rejects.toThrow(); // already refused by visibility
    await social.block(c.bob, c.author); // bob blocks author: bob's earlier items hidden for author too
    expect((await inbox.list(c.author, { limit: 50 })).items.some((i) => i.actorId === c.bob)).toBe(false);
    await social.unblock(c.bob, c.author);
    expect((await inbox.list(c.author, { limit: 50 })).items.some((i) => i.actorId === c.bob)).toBe(true);
  });

  it('platform removal notifies the author; the database refuses malformed rows', async () => {
    await posts.remove(post);
    const removed = (await inbox.list(c.author, { limit: 50 })).items.find((i) => i.outcome === 'removed');
    expect(removed).toMatchObject({ kind: 'moderation_outcome', subjectKind: 'post' });
    await expect(admin.query("INSERT INTO community_notifications (recipient_id, actor_id, kind, dedupe_key) VALUES ($1,$1,'post_like','x')", [c.ann])).rejects.toThrow(); // no self
    await expect(admin.query("INSERT INTO community_notifications (recipient_id, kind, dedupe_key) VALUES ($1,'post_like','y')", [c.ann]).then(() => admin.query("INSERT INTO community_notifications (recipient_id, kind, outcome, dedupe_key) VALUES ($1,'post_like','removed','z')", [c.ann]))).rejects.toThrow();
  });
});
