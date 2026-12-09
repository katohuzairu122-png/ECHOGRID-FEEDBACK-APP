import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityResharesService } from '../../src/community/community-reshares.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

type K = 'author' | 'sharer' | 'fan' | 'stranger' | 'quiet';
type QueueRow = { revision_id: string; handle: string };

/** COM-LIVE-07/20: in-app reshare preserves the original's visibility and never exposes hidden content. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('Reshares (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let shares: CommunityResharesService;
  let feed: ReturnType<typeof createNetworkFeedSource>; let moderator: string; let post: string;
  const c = {} as Record<K, string>;
  const entries = async (viewer: K, filter: 'all' | 'following' = 'all') =>
    (await feed.listVisible({ customerId: c[viewer], cursor: null, limit: 50, filter, includeBusinessPosts: false, includeCustomerPosts: true })).items.filter((i) => i.handle === post);
  const sharedBy = async (viewer: K, filter: 'all' | 'following' = 'all') => (await entries(viewer, filter)).filter((i) => i.sharedById);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); shares = new CommunityResharesService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`sh-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'sharer', 'fan', 'stranger', 'quiet'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: k !== 'quiet' });
    }
    post = (await posts.create(c.author, { kind: 'recommendation', body: `shareable ${run}`, contentLocale: 'en' })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('an unpublished post cannot be reshared', async () => {
    await expect(shares.share(c.sharer, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === post);
    if (!rev) throw new Error('missing revision');
    await posts.decide(moderator, rev.revision_id, { approve: true });
  });

  it('own post and non-discoverable sharers are refused; repeats and 20 concurrent shares leave one reshare', async () => {
    await expect(shares.share(c.author, post)).rejects.toMatchObject({ code: 'COMMUNITY_SELF_SHARE' });
    await expect(shares.share(c.quiet, post)).rejects.toMatchObject({ code: 'COMMUNITY_PROFILE_REQUIRED' });
    await expect(shares.share(c.sharer, 'short')).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    const results = await Promise.all(Array.from({ length: 20 }, () => shares.share(c.sharer, post)));
    expect(results.every((r) => r.shared)).toBe(true);
    expect((await admin.query('SELECT count(*)::int n FROM community_customer_reshares r JOIN community_customer_posts p ON p.id = r.post_id WHERE p.handle = $1', [post])).rows[0].n).toBe(1);
  });

  it('the feed shows the original plus a reshare entry naming the sharer, with a derived share count', async () => {
    const all = await entries('fan');
    expect(all).toHaveLength(2);
    expect(all.find((i) => i.sharedById)).toMatchObject({ sharedById: c.sharer, authorId: c.author, shareCount: 1 });
    expect(all.find((i) => !i.sharedById)).toMatchObject({ authorId: c.author, shareCount: 1 });
    expect(JSON.stringify(all)).not.toMatch(/phone|email|recipient/i);
  });

  it('COMMUNITY-FINAL-01: the feed tells each viewer whether they themselves shared a post, so the control can undo it', async () => {
    expect((await entries('fan')).every((i) => i.viewerShared === false)).toBe(true);
    const mine = await entries('sharer');
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((i) => i.viewerShared === true)).toBe(true);
  });

  it('Following shows a reshare only for followers of the sharer or the author', async () => {
    expect(await sharedBy('fan', 'following')).toHaveLength(0);
    await social.follow(c.fan, c.sharer);
    expect(await sharedBy('fan', 'following')).toHaveLength(1);
    await social.unfollow(c.fan, c.sharer);
    await social.follow(c.stranger, c.author);
    expect(await sharedBy('stranger', 'following')).toHaveLength(1);
    expect(await sharedBy('sharer', 'following')).toHaveLength(1);
  });

  it('a block hides the reshare for the blocked pair and retracts reshares across the block', async () => {
    await social.block(c.fan, c.sharer);
    expect(await sharedBy('fan')).toHaveLength(0);
    expect(await sharedBy('stranger')).toHaveLength(1);
    await social.unblock(c.fan, c.sharer);
    await social.block(c.author, c.sharer);
    expect((await admin.query('SELECT count(*)::int n FROM community_customer_reshares r JOIN community_customer_posts p ON p.id = r.post_id WHERE p.handle = $1', [post])).rows[0].n).toBe(0);
    await social.unblock(c.author, c.sharer);
    await shares.share(c.sharer, post);
  });

  it('a sharer who opts out of discoverability disappears from the feed; opting back in restores them', async () => {
    await social.upsertOwn(c.sharer, { displayName: `sharer ${run}`, discoverable: false });
    expect(await sharedBy('stranger')).toHaveLength(0);
    expect(await sharedBy('sharer')).toHaveLength(1);
    await social.upsertOwn(c.sharer, { displayName: `sharer ${run}`, discoverable: true });
    expect(await sharedBy('stranger')).toHaveLength(1);
  });

  it('unshare is exact; withdrawing or removing the original removes every reshare entry; a sharer can still retract', async () => {
    await shares.share(c.fan, post);
    expect((await shares.unshare(c.fan, post)).shared).toBe(false);
    expect((await shares.unshare(c.fan, post)).shared).toBe(false);
    await posts.remove(post);
    expect(await entries('stranger')).toHaveLength(0);
    await expect(shares.share(c.fan, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect((await shares.unshare(c.sharer, post)).shared).toBe(false);
  });
});
