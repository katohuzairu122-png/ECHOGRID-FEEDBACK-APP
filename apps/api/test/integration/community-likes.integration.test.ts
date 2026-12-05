import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityLikesService } from '../../src/community/community-likes.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

type K = 'author' | 'fan' | 'rival' | 'fan2';
type QueueRow = { revision_id: string; handle: string };

/** COM-LIVE-05/19: one active like per customer and post, concurrency-safe, visibility-gated, block-aware. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('Likes (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let likes: CommunityLikesService;
  let feed: ReturnType<typeof createNetworkFeedSource>; let moderator: string; let handle: string;
  const c = {} as Record<K, string>;
  const rows = async (post: string) => (await admin.query('SELECT count(*)::int n FROM community_customer_post_likes l JOIN community_customer_posts p ON p.id = l.post_id WHERE p.handle = $1', [post])).rows[0].n as number;
  const feedItem = async (viewer: string) =>
    (await feed.listVisible({ customerId: viewer, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.find((i) => i.handle === handle);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); likes = new CommunityLikesService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`lk-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'fan', 'rival', 'fan2'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: true });
    }
    handle = (await posts.create(c.author, { kind: 'status', body: `likeable ${run}`, contentLocale: 'en' })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('an unapproved post cannot be liked and does not reveal itself', async () => {
    await expect(likes.like(c.fan, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === handle);
    if (!rev) throw new Error('missing revision');
    await posts.decide(moderator, rev.revision_id, { approve: true });
  });

  it('likes are idempotent and 25 concurrent likes by one customer leave exactly one row', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => likes.like(c.fan, handle)));
    expect(results.every((r) => r.liked)).toBe(true);
    expect(await rows(handle)).toBe(1);
    await likes.like(c.fan2, handle);
    expect((await likes.like(c.fan, handle)).likeCount).toBe(2);
  });

  it('the feed shows the derived count and the viewer state', async () => {
    expect(await feedItem(c.fan)).toMatchObject({ likeCount: 2, viewerLiked: true });
    expect(await feedItem(c.rival)).toMatchObject({ likeCount: 2, viewerLiked: false });
  });

  it('unlike is idempotent and exact', async () => {
    expect(await likes.unlike(c.fan2, handle)).toEqual({ liked: false, likeCount: 1 });
    expect(await likes.unlike(c.fan2, handle)).toEqual({ liked: false, likeCount: 1 });
    await expect(likes.unlike(c.fan, 'short')).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('a block makes the post un-likeable both ways and retracts existing likes across it', async () => {
    await social.block(c.author, c.fan);
    expect(await rows(handle)).toBe(0);
    await expect(likes.like(c.fan, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect(await feedItem(c.fan)).toBeUndefined();
    await social.unblock(c.author, c.fan);
    await likes.like(c.fan, handle);
    await social.block(c.fan, c.author);
    expect(await rows(handle)).toBe(0);
    await social.unblock(c.fan, c.author);
  });

  it('withdrawal hides the post from likes, but a customer can still retract their own like', async () => {
    await likes.like(c.rival, handle);
    await posts.withdraw(c.author, handle);
    await expect(likes.like(c.fan, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect((await likes.unlike(c.rival, handle)).liked).toBe(false);
    expect(await rows(handle)).toBe(0);
  });
});
