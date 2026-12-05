import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService, MAX_PENDING_POSTS_PER_CUSTOMER } from '../../src/community/community-customer-posts.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

/** COM-LIVE-02/03/04 + Following: pre-moderation, feed composition, customer follows, blocks, ownership. Synthetic customers only. */
type QueueRow = { revision_id: string; handle: string };
type OwnRow = { handle: string; state: string };

describe.skipIf(!process.env.DATABASE_URL)('Customer posts and feed composition (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let posts: CommunityCustomerPostsService; let social: CommunityProfilesService; let feed: ReturnType<typeof createNetworkFeedSource>;
  let moderator: string; type K = 'author' | 'reader' | 'other' | 'stranger'; const c = {} as Record<K, string>;
  const list = async (viewer: string, filter: 'all' | 'following' = 'all', customer = true) =>
    (await feed.listVisible({ customerId: viewer, cursor: null, limit: 50, filter, includeBusinessPosts: false, includeCustomerPosts: customer })).items;
  const pendingRev = async (handle: string): Promise<QueueRow> => {
    const row = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === handle);
    if (!row) throw new Error(`no pending revision for ${handle}`);
    return row;
  };
  const mine = async (viewer: string, tag: string, filter: 'all' | 'following' = 'all') => (await list(viewer, filter)).filter((i) => i.body.includes(tag));

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    posts = new CommunityCustomerPostsService(db); social = new CommunityProfilesService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`mod-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'reader', 'other', 'stranger'] as const) {
      c[k] = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: k !== 'stranger' });
    }
  });
  afterAll(async () => { await admin.end(); });

  it('requires a discoverable profile and validates the body', async () => {
    await expect(posts.create(c.stranger, { kind: 'status', body: 'hi', contentLocale: 'en' })).rejects.toMatchObject({ code: 'COMMUNITY_PROFILE_REQUIRED' });
    await expect(posts.create(c.author, { kind: 'status', body: '<script>', contentLocale: 'en' })).rejects.toThrow();
    await expect(posts.create(c.author, { kind: 'status', body: 'x', contentLocale: 'en', customerId: c.reader } as never)).rejects.toThrow();
  });

  it('a pending post is invisible to everyone but its author list; approval publishes it', async () => {
    const tag = `T1-${run}`;
    const { handle } = await posts.create(c.author, { kind: 'recommendation', body: `Great place ${tag}`, contentLocale: 'en' });
    expect(await mine(c.reader, tag)).toHaveLength(0);
    expect((await posts.listOwn(c.author)).some((p) => p.handle === handle && p.state === 'pending')).toBe(true);
    const rev = await pendingRev(handle);
    expect(JSON.stringify(rev)).not.toMatch(/phone|email/i);
    await posts.decide(moderator, rev.revision_id, { approve: true });
    const items = await mine(c.reader, tag);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ contentClass: 'customer_post', authorId: c.author, postKind: 'recommendation' });
    expect(await mine(c.reader, tag, 'following')).toHaveLength(0);
    await social.follow(c.reader, c.author);
    expect(await mine(c.reader, tag, 'following')).toHaveLength(1);
    expect(await mine(c.other, tag, 'following')).toHaveLength(0);
    expect((await list(c.reader, 'all', false)).some((i) => i.body.includes(tag))).toBe(false); // control off: nothing
    await expect(posts.decide(moderator, rev.revision_id, { approve: true })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' }); // already decided
  });

  it('edits stay pending while the approved text stays live; rejection keeps the old text', async () => {
    const tag = `T2-${run}`;
    const { handle } = await posts.create(c.author, { kind: 'status', body: `v1 ${tag}`, contentLocale: 'en' });
    const q1 = await pendingRev(handle);
    await posts.decide(moderator, q1.revision_id, { approve: true });
    await posts.edit(c.author, handle, { body: `v2 ${tag}` });
    expect((await mine(c.reader, tag)).map((i) => i.body)).toEqual([`v1 ${tag}`]);
    await expect(posts.edit(c.other, handle, { body: 'hijack' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    const q2 = await pendingRev(handle);
    await posts.decide(moderator, q2.revision_id, { approve: false, reasonCode: 'spam_or_duplicate' });
    expect((await mine(c.reader, tag)).map((i) => i.body)).toEqual([`v1 ${tag}`]);
    await posts.edit(c.author, handle, { body: `v3 ${tag}` });
    const q3 = await pendingRev(handle);
    await posts.decide(moderator, q3.revision_id, { approve: true });
    expect((await mine(c.reader, tag)).map((i) => i.body)).toEqual([`v3 ${tag}`]);
    await expect(posts.decide(moderator, q3.revision_id, { approve: false, reasonCode: 'nonsense' as never })).rejects.toThrow();
  });

  it('blocks, suspension, opt-out and deletion remove the post from the feed', async () => {
    const tag = `T3-${run}`;
    const { handle } = await posts.create(c.author, { kind: 'status', body: `bye ${tag}`, contentLocale: 'en' });
    await posts.decide(moderator, (await pendingRev(handle)).revision_id, { approve: true });
    expect(await mine(c.other, tag)).toHaveLength(1);
    await social.block(c.other, c.author);
    expect(await mine(c.other, tag)).toHaveLength(0);
    expect(await mine(c.author, tag)).toHaveLength(1); // own post stays visible to the author
    await social.unblock(c.other, c.author);
    await admin.query("UPDATE customers SET status='suspended', suspended_until = now() + interval '1 day' WHERE id=$1", [c.author]);
    expect(await mine(c.other, tag)).toHaveLength(0);
    await admin.query("UPDATE customers SET status='active', suspended_until=NULL WHERE id=$1", [c.author]);
    await social.upsertOwn(c.author, { displayName: `author ${run}`, discoverable: false });
    expect(await mine(c.other, tag)).toHaveLength(0);
    await social.upsertOwn(c.author, { displayName: `author ${run}`, discoverable: true });
    expect(await mine(c.other, tag)).toHaveLength(1);
    await posts.withdraw(c.author, handle);
    expect(await mine(c.other, tag)).toHaveLength(0);
    await expect(posts.withdraw(c.other, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('business association needs an active loyalty account; pending posts are capped', async () => {
    await expect(posts.create(c.author, { kind: 'purchase_experience', body: 'x', contentLocale: 'en', businessId: crypto.randomUUID() })).rejects.toMatchObject({ code: 'COMMUNITY_BUSINESS_NOT_ELIGIBLE' });
    const cap = (await admin.query("SELECT count(*)::int n FROM community_customer_posts WHERE author_customer_id=$1 AND state='pending'", [c.author])).rows[0].n;
    for (let i = cap; i < MAX_PENDING_POSTS_PER_CUSTOMER; i++) await posts.create(c.author, { kind: 'status', body: `fill ${i} ${run}`, contentLocale: 'en' });
    await expect(posts.create(c.author, { kind: 'status', body: 'one too many', contentLocale: 'en' })).rejects.toMatchObject({ code: 'COMMUNITY_POST_PENDING_LIMIT' });
  });
});
