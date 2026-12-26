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

  it('TENTASHIP COMMUNITY-AUTO-03: posting and approval never create or change any points record for the author', async () => {
    const tables = ['community_point_accounts', 'community_point_transactions', 'community_point_award_decisions', 'loyalty_accounts', 'loyalty_purchase_events', 'loyalty_program_progress'];
    const counts = async () => { const out: Record<string, number> = {}; for (const t of tables) out[t] = (await admin.query(`SELECT count(*)::int n FROM ${t} WHERE customer_id = $1`, [c.reader])).rows[0].n as number; return out; };
    const before = await counts();
    const tag = `NOPTS-${run}`;
    const { handle } = await posts.create(c.reader, { kind: 'status', body: `No points ${tag}`, contentLocale: 'en' });
    expect(await counts()).toEqual(before);
    await posts.decide(moderator, (await pendingRev(handle)).revision_id, { approve: true });
    expect(await mine(c.other, tag)).toHaveLength(1);
    expect(await counts()).toEqual(before);
  });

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

  it('E-5: edits are allowed for 24 hours from the ORIGINAL publication, never move that anchor, and are refused afterwards', async () => {
    const tag = `T2E-${run}`;
    const { handle } = await posts.create(c.author, { kind: 'status', body: `e1 ${tag}`, contentLocale: 'en' });
    await posts.decide(moderator, (await pendingRev(handle)).revision_id, { approve: true });
    const stamp = async () => (await admin.query('select published_at, created_at from community_customer_posts where handle = $1', [handle])).rows[0] as { published_at: Date; created_at: Date };
    const first = await stamp();
    const own = async () => ((await posts.listOwn(c.author)) as Array<{ handle: string; editable_until: Date }>).find((r) => r.handle === handle)!;
    expect(new Date((await own()).editable_until).getTime()).toBe(new Date(first.published_at).getTime() + 24 * 3600_000);
    // An edit inside the window works, and approving it does not reset publication time or the window.
    await posts.edit(c.author, handle, { body: `e2 ${tag}` });
    await posts.decide(moderator, (await pendingRev(handle)).revision_id, { approve: true });
    expect(new Date((await stamp()).published_at).getTime()).toBe(new Date(first.published_at).getTime());
    expect(new Date((await own()).editable_until).getTime()).toBe(new Date(first.published_at).getTime() + 24 * 3600_000);
    // 25 hours after the original publication the author can no longer edit; content, ownership and revisions stay as they were.
    await admin.query("update community_customer_posts set published_at = now() - interval '25 hours' where handle = $1", [handle]);
    await expect(posts.edit(c.author, handle, { body: `e3 ${tag}` })).rejects.toMatchObject({ code: 'EDIT_WINDOW_CLOSED', status: 409 });
    expect((await mine(c.reader, tag)).map((i) => i.body)).toEqual([`e2 ${tag}`]);
    const revisions = Number((await admin.query('select count(*)::int as n from community_customer_post_revisions r join community_customer_posts p on p.id = r.post_id where p.handle = $1', [handle])).rows[0].n);
    expect(revisions).toBe(2);
    // Just inside the window still works.
    await admin.query("update community_customer_posts set published_at = now() - interval '23 hours 59 minutes' where handle = $1", [handle]);
    await expect(posts.edit(c.author, handle, { body: `e4 ${tag}` })).resolves.toMatchObject({ handle });
    // The boundary: a few seconds inside is allowed, a few seconds outside is refused.
    await admin.query("update community_customer_posts set published_at = now() - interval '24 hours' + interval '30 seconds' where handle = $1", [handle]);
    await expect(posts.edit(c.author, handle, { body: `e5 ${tag}` })).resolves.toMatchObject({ handle });
    await admin.query("update community_customer_posts set published_at = now() - interval '24 hours' - interval '2 seconds' where handle = $1", [handle]);
    await expect(posts.edit(c.author, handle, { body: `e6 ${tag}` })).rejects.toMatchObject({ code: 'EDIT_WINDOW_CLOSED', status: 409 });
    // Someone else's post cannot be edited, and the answer does not reveal that it exists.
    await expect(posts.edit(c.other, handle, { body: `x ${tag}` })).rejects.toMatchObject({ status: 404 });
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

  it('HFR-11-R05: the moderation queue and the published list are paginated, filtered by language, stable, and show live text only', async () => {
    const tag = `pg-${crypto.randomUUID().slice(0, 6)}`;
    const authors: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const id = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id as string;
      await social.upsertOwn(id, { displayName: `pg${i} ${tag}`, discoverable: true });
      authors.push(id);
    }
    const handles: string[] = [];
    for (const [i, author] of authors.entries()) {
      handles.push((await posts.create(author, { kind: 'status', body: `Paged ${tag} ${i}`, contentLocale: i === 2 ? 'fr' : 'en' })).handle);
    }
    const mineOf = (rows: unknown[]) => (rows as { body: string }[]).filter((r) => r.body.includes(tag));
    const everything = mineOf(await posts.queue({ limit: 100 }));
    expect(everything.map((r) => r.body)).toEqual([`Paged ${tag} 0`, `Paged ${tag} 1`, `Paged ${tag} 2`]); // oldest first, stable
    const total = ((await posts.queue({ limit: 100 })) as unknown[]).length;
    const first = (await posts.queue({ limit: 1, offset: 0 })) as { revision_id: string }[];
    const second = (await posts.queue({ limit: 1, offset: 1 })) as { revision_id: string }[];
    expect(first).toHaveLength(1); expect(second).toHaveLength(1);
    expect(first[0]!.revision_id).not.toBe(second[0]!.revision_id);
    expect(((await posts.queue({ limit: 100, offset: total })) as unknown[])).toHaveLength(0);
    expect(mineOf(await posts.queue({ limit: 100, locale: 'fr' })).map((r) => r.body)).toEqual([`Paged ${tag} 2`]);
    expect(mineOf(await posts.queue({ limit: 100, locale: 'ar' }))).toHaveLength(0);
    // a bare number is still the legacy limit
    expect(((await posts.queue(1)) as unknown[])).toHaveLength(1);

    const rev0 = await pendingRev(handles[0]!);
    await posts.decide(moderator, rev0.revision_id, { approve: true });
    const live = mineOf(await posts.published({ limit: 100 }));
    expect(live.map((r) => r.body)).toEqual([`Paged ${tag} 0`]);
    expect(mineOf(await posts.published({ limit: 100, locale: 'fr' }))).toHaveLength(0);
    expect(((await posts.published({ limit: 1, offset: 0 })) as unknown[]).length).toBeLessThanOrEqual(1);
    await posts.remove(handles[0]!);
    expect(mineOf(await posts.published({ limit: 100 }))).toHaveLength(0);
  });
});

