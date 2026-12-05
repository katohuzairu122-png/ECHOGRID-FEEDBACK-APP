import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCommentsService } from '../../src/community/community-comments.service';
import { CommunityLikesService } from '../../src/community/community-likes.service';
import { emitCommunityNotification } from '../../src/community/community-notifications.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

type QueueRow = { revision_id: string; handle: string };

/**
 * An anonymized customer (the D2-FINAL privacy shell) must disappear from the Community at once, even though the shell row and its
 * community rows still exist: no profile, no post in any feed, no comment, no search or suggestion hit, and no notification can be addressed to them.
 * Synthetic customers only; anonymization is performed as the privacy owner role, the only role the database allows to do it.
 */
describe.skipIf(!process.env.DATABASE_URL)('Anonymized customers vanish from the Community (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let social: CommunityProfilesService; let posts: CommunityCustomerPostsService; let comments: CommunityCommentsService;
  let likes: CommunityLikesService; let feed: ReturnType<typeof createNetworkFeedSource>;
  let moderator: string; let author: string; let reader: string; let post: string;
  const inFeed = async () => (await feed.listVisible({ customerId: reader, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.some((i) => i.handle === post);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    social = new CommunityProfilesService(db); posts = new CommunityCustomerPostsService(db); comments = new CommunityCommentsService(db);
    likes = new CommunityLikesService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await admin.query("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`an-${run}@example.test`])).rows[0].id;
    for (const k of ['author', 'reader'] as const) {
      const id = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id as string;
      await social.upsertOwn(id, { displayName: `${k} ${run}`, discoverable: true });
      if (k === 'author') author = id; else reader = id;
    }
    post = (await posts.create(author, { kind: 'status', body: `Visible ${run}`, contentLocale: 'en' })).handle;
    const rev = ((await posts.queue(100)) as QueueRow[]).find((r) => r.handle === post);
    await posts.decide(moderator, rev!.revision_id, { approve: true });
    await comments.create(author, post, { body: `own ${run}` });
    await social.follow(reader, author);
  });
  afterAll(async () => { await admin.end(); });

  it('is visible before anonymization', async () => {
    expect(await inFeed()).toBe(true);
    expect((await social.getProfile(reader, author)).displayName).toContain('author');
    expect((await comments.list(reader, post, { limit: 10 })).items).toHaveLength(1);
  });

  it('vanishes everywhere after anonymization, and nothing can be addressed to the shell', async () => {
    await admin.query('BEGIN'); await admin.query('SET LOCAL ROLE customer_privacy_owner');
    await admin.query('UPDATE customers SET anonymized_at = now() WHERE id = $1', [author]);
    await admin.query('COMMIT');
    expect(await inFeed()).toBe(false);
    await expect(social.getProfile(reader, author)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect((await social.search(reader, `author ${run}`)).items).toHaveLength(0);
    expect((await social.suggestions(reader)).items.some((i: { customerId: string }) => i.customerId === author)).toBe(false);
    await expect(comments.list(reader, post, { limit: 10 })).rejects.toThrow();
    await expect(likes.like(reader, post)).rejects.toThrow();
    await emitCommunityNotification(buildDb(admin) as never, { recipientId: author, actorId: reader, kind: 'new_follower', dedupeKey: `after-${run}` });
    expect((await admin.query('select 1 from community_notifications where recipient_id = $1 and dedupe_key = $2', [author, `after-${run}`])).rows).toHaveLength(0);
  });
});
