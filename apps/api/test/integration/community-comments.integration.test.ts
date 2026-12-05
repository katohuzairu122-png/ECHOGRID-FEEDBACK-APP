import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCommentsService } from '../../src/community/community-comments.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

type K = 'author' | 'ann' | 'bob' | 'cy';
type QueueRow = { revision_id: string; handle: string };

/** COM-LIVE-06: comments and one-level replies. Visibility, blocks, ownership, pagination, counts. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('Comments and replies (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let comments: CommunityCommentsService;
  let feed: ReturnType<typeof createNetworkFeedSource>; let moderator: string; let post: string; let otherPost: string;
  const c = {} as Record<K, string>;
  const names = async (viewer: K, handle = post) => (await comments.list(c[viewer], handle, { limit: 50 })).items.map((i) => i.body);
  const feedItem = async (viewer: K) =>
    (await feed.listVisible({ customerId: c[viewer], cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.find((i) => i.handle === post);
  const publish = async (handle: string) => {
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === handle);
    if (!rev) throw new Error('missing revision');
    await posts.decide(moderator, rev.revision_id, { approve: true });
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); comments = new CommunityCommentsService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`cm-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'ann', 'bob', 'cy'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: k === 'author' });
    }
    post = (await posts.create(c.author, { kind: 'status', body: `thread ${run}`, contentLocale: 'en' })).handle;
    otherPost = (await posts.create(c.author, { kind: 'status', body: `other ${run}`, contentLocale: 'en' })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('an unpublished post cannot be commented on and does not reveal itself', async () => {
    await expect(comments.create(c.ann, post, { body: 'early' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(comments.list(c.ann, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await publish(post); await publish(otherPost);
  });

  it('comments, replies, one-level nesting, counts and pagination', async () => {
    const first = await comments.create(c.ann, post, { body: `first ${run}` });
    const second = await comments.create(c.bob, post, { body: `second ${run}` });
    await comments.create(c.bob, post, { body: `third ${run}` });
    const reply = await comments.create(c.cy, post, { body: `reply ${run}`, parentHandle: first.handle });
    await expect(comments.create(c.ann, post, { body: 'nested', parentHandle: reply.handle })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(comments.create(c.ann, otherPost, { body: 'cross', parentHandle: first.handle })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect(await names('ann')).toEqual([`first ${run}`, `second ${run}`, `third ${run}`]);
    const top = await comments.list(c.bob, post, { limit: 2 });
    expect(top.items).toHaveLength(2);
    expect(top.items[0]).toMatchObject({ replyCount: 1, mine: false });
    const rest = await comments.list(c.bob, post, { limit: 2, cursor: top.nextCursor });
    expect(rest.items.map((i) => i.body)).toEqual([`third ${run}`]);
    expect(rest.nextCursor).toBeNull();
    expect((await comments.listReplies(c.ann, first.handle)).items.map((i) => i.body)).toEqual([`reply ${run}`]);
    expect((await feedItem('ann'))?.commentCount).toBe(4);
    expect(JSON.stringify(top)).not.toMatch(/phone|email/i);
    await expect(comments.list(c.ann, post, { cursor: 'garbage!' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    void second;
  });

  it('only the author edits or deletes a comment; edits are marked; deleting a comment hides its replies', async () => {
    const mine = await comments.create(c.ann, post, { body: `mine ${run}` });
    await expect(comments.edit(c.bob, mine.handle, { body: 'hijack' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(comments.withdraw(c.bob, mine.handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await comments.edit(c.ann, mine.handle, { body: `edited ${run}` });
    expect((await comments.list(c.bob, post, { limit: 50 })).items.find((i) => i.handle === mine.handle)).toMatchObject({ body: `edited ${run}`, edited: true });
    await comments.create(c.cy, post, { body: `child ${run}`, parentHandle: mine.handle });
    const before = (await feedItem('bob'))?.commentCount ?? 0;
    await comments.withdraw(c.ann, mine.handle);
    expect((await names('bob')).some((b) => b.includes('edited') || b.includes('child'))).toBe(false);
    expect((await feedItem('bob'))?.commentCount).toBe(before - 2);
    await expect(comments.listReplies(c.bob, mine.handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('blocks hide each other\'s comments both ways without deleting them', async () => {
    const t = await comments.create(c.ann, post, { body: `blockme ${run}` });
    await social.block(c.bob, c.ann);
    expect((await names('bob')).some((b) => b.includes('blockme'))).toBe(false);
    expect((await names('ann')).some((b) => b.includes('blockme'))).toBe(true);
    await social.block(c.ann, c.bob);
    expect((await names('ann')).some((b) => b.includes('second') || b.includes('third'))).toBe(false);
    await social.unblock(c.bob, c.ann); await social.unblock(c.ann, c.bob);
    expect((await names('bob')).some((b) => b.includes('blockme'))).toBe(true);
    await expect(comments.create(c.bob, post, { body: 'reply', parentHandle: t.handle })).resolves.toBeTruthy();
  });

  it('a post author who blocks a commenter hides the post from them, so they cannot comment', async () => {
    await social.block(c.author, c.cy);
    await expect(comments.create(c.cy, post, { body: 'nope' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(comments.list(c.cy, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.unblock(c.author, c.cy);
  });

  it('input is validated, a profile is required, and platform takedown removes a comment', async () => {
    await expect(comments.create(c.ann, post, { body: '<script>' })).rejects.toThrow();
    await expect(comments.create(c.ann, post, { body: 'x', authorCustomerId: c.bob } as never)).rejects.toThrow();
    const noProfile = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id as string;
    await expect(comments.create(noProfile, post, { body: 'hello' })).rejects.toMatchObject({ code: 'COMMUNITY_PROFILE_REQUIRED' });
    const t = await comments.create(c.ann, post, { body: `takedown ${run}` });
    await comments.remove(t.handle);
    expect((await names('bob')).some((b) => b.includes('takedown'))).toBe(false);
    await expect(comments.remove(t.handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('withdrawing the post makes every comment unreachable', async () => {
    await posts.withdraw(c.author, otherPost);
    await expect(comments.list(c.ann, otherPost)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });
});
