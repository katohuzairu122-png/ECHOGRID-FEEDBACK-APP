import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

/** MEDIA-02E against REAL PostgreSQL: customer direct publication on the shared screening contract, behind the default-off control. Synthetic customers only. */
describe.skipIf(!process.env.DATABASE_URL)('MEDIA-02E customer direct publication (integration)', () => {
  // This identifier also appears in fixture prose. Keep the same unique suffix
// without accidentally generating text that resembles a phone number.
const run = crypto.randomUUID().slice(0, 8).replace(/\d/g, (digit) => String.fromCharCode(103 + Number(digit)));
  let admin: Client; let direct: CommunityCustomerPostsService; let closed: CommunityCustomerPostsService; let feed: ReturnType<typeof createNetworkFeedSource>;
  let author: string; let viewer: string; let hidden: string; let moderator: string;
  const q = async (text: string, values: unknown[] = []) => (await admin.query(text, values)).rows;
  const visible = async (handle: string) =>
    (await feed.listVisible({ customerId: viewer, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.some((i) => i.handle === handle);
  const count = async () => (await q('select count(*)::int n from community_customer_posts where author_customer_id=$1', [author]))[0].n as number;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    direct = new CommunityCustomerPostsService(db, { direct: true }); closed = new CommunityCustomerPostsService(db); feed = createNetworkFeedSource(buildDb(admin));
    const social = new CommunityProfilesService(db);
    moderator = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`m02e-${run}@example.test`]))[0].id;
    for (const k of ['author', 'viewer', 'hidden'] as const) {
      const id = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id as string;
      await social.upsertOwn(id, { displayName: `${k} ${run}`, discoverable: k !== 'hidden' });
      if (k === 'author') author = id; else if (k === 'viewer') viewer = id; else hidden = id;
    }
  });
  afterAll(async () => { await admin.end(); });

  it('with the control closed every post still waits for a moderator (existing behaviour unchanged)', async () => {
    const r = await closed.create(author, { kind: 'status', body: `closed control note ${run}`, contentLocale: 'en' });
    expect(r).toEqual({ handle: r.handle, state: 'pending' });
    expect(await visible(r.handle)).toBe(false);
  });

  it('PASS publishes at once with evidence, no human decider, and the post is visible to another customer', async () => {
    const r = await direct.create(author, { kind: 'recommendation', body: `I really enjoyed the new loyalty rewards at my local cafe ${run}. #loyalty`, contentLocale: 'en' });
    expect(r).toMatchObject({ state: 'published', outcome: 'PASS' });
    const [rev] = await q("select r.status, r.decision_basis, r.decided_by, r.publication_id from community_customer_post_revisions r join community_customer_posts p on p.id=r.post_id where p.handle=$1", [r.handle]);
    expect(rev).toMatchObject({ status: 'approved', decision_basis: 'direct', decided_by: null });
    expect(rev.publication_id).toBeTruthy();
    expect(await visible(r.handle)).toBe(true);
    // moderators keep authority: a published direct post can be removed and disappears
    await closed.remove(r.handle);
    expect(await visible(r.handle)).toBe(false);
  });

  it('CORRECTION_REQUIRED and BLOCKED store nothing and name the rule; a mention is a correction; duplicates are refused', async () => {
    const before = await count();
    await expect(direct.create(author, { kind: 'status', body: `Hello @some-cafe thanks ${run}`, contentLocale: 'en' })).rejects.toMatchObject({ status: 422, code: 'COMMUNITY_POST_SCREENING' });
    await expect(direct.create(author, { kind: 'status', body: `See http://192.168.0.1/login now ${run}`, contentLocale: 'en' })).rejects.toMatchObject({ status: 422 });
    const text = `A completely original thought about community rewards ${run}.`;
    await direct.create(author, { kind: 'status', body: text, contentLocale: 'en' });
    await expect(direct.create(author, { kind: 'status', body: text, contentLocale: 'en' })).rejects.toMatchObject({ code: 'COMMUNITY_POST_SCREENING' });
    expect(await count()).toBe(before + 1);
  });

  it('REVIEW_REQUIRED goes to the existing moderator queue and is not public', async () => {
    const r = await direct.create(author, { kind: 'status', body: `Shortened link for you https://bit.ly/abc123 ${run}`, contentLocale: 'en' });
    expect(r).toMatchObject({ state: 'pending', outcome: 'REVIEW_REQUIRED' });
    expect(await visible(r.handle)).toBe(false);
    expect(((await closed.queue(100)) as { handle: string }[]).some((x) => x.handle === r.handle)).toBe(true);
  });

  it('an edit that passes goes live as a new revision and supersedes the previous one; an edit that fails changes nothing', async () => {
    const r = await direct.create(author, { kind: 'status', body: `First version of my story about local shops ${run}`, contentLocale: 'en' });
    expect(r.state).toBe('published');
    const e = await direct.edit(author, r.handle, { body: `Second version with more detail about the local shops I visit ${run}` });
    expect(e).toMatchObject({ state: 'published', outcome: 'PASS' });
    const revs = await q("select r.revision_no, r.status from community_customer_post_revisions r join community_customer_posts p on p.id=r.post_id where p.handle=$1 order by revision_no", [r.handle]);
    expect(revs.map((x) => x.status)).toEqual(['superseded', 'approved']);
    await expect(direct.edit(author, r.handle, { body: `Mention @someone ${run}` })).rejects.toMatchObject({ code: 'COMMUNITY_POST_SCREENING' });
    expect((await q("select r.status from community_customer_post_revisions r join community_customer_posts p on p.id=r.post_id where p.handle=$1 and r.revision_no=2", [r.handle]))[0].status).toBe('approved');
  });

  it('a customer without a discoverable profile is still refused, and nothing is published', async () => {
    await expect(direct.create(hidden, { kind: 'status', body: `I should not be able to post ${run}`, contentLocale: 'en' })).rejects.toMatchObject({ code: 'COMMUNITY_PROFILE_REQUIRED' });
  });

  it('the database refuses forged, foreign, rewritten and deleted direct-publication evidence', async () => {
    const r = await closed.create(author, { kind: 'status', body: `Forgery target about neighbourhood shops ${run}`, contentLocale: 'en' });
    const [{ id: revId, post_id: postId }] = await q("select r.id, r.post_id from community_customer_post_revisions r join community_customer_posts p on p.id=r.post_id where p.handle=$1", [r.handle]);
    // approving as 'direct' with no evidence
    await expect(admin.query("update community_customer_post_revisions set status='approved', decided_at=now(), decision_basis='direct' where id=$1", [revId])).rejects.toThrow(/community_customer_rev_direct_evidence|needs its own PASS evidence/);
    const digest = (await q("select encode(sha256(convert_to(body || chr(1) || content_locale,'UTF8')),'hex') d from community_customer_post_revisions where id=$1", [revId]))[0].d;
    const ins = (cust: string, dig: string) => admin.query("insert into community_customer_publications(revision_id,post_id,author_customer_id,content_digest,screening_outcome,policy_version) values($1,$2,$3,$4,'PASS','t')", [revId, postId, cust, dig]);
    await expect(ins(viewer, digest)).rejects.toThrow(/post author/);
    await expect(ins(author, 'a'.repeat(64))).rejects.toThrow(/digest does not match/);
    await expect(ins(hidden, digest)).rejects.toThrow();
    await expect(admin.query("insert into community_customer_publications(revision_id,post_id,author_customer_id,content_digest,screening_outcome,policy_version) values($1,$2,$3,$4,'REVIEW_REQUIRED','t')", [revId, postId, author, digest])).rejects.toThrow(/pass_only|REVIEW/i);
    // genuine evidence is accepted, then immutable
    const ok = await ins(author, digest); expect(ok.rowCount).toBe(1);
    const [ev] = await q('select id from community_customer_publications where revision_id=$1', [revId]);
    await expect(admin.query("update community_customer_publications set policy_version='x' where id=$1", [ev.id])).rejects.toThrow(/append-only/);
    await expect(admin.query('delete from community_customer_publications where id=$1', [ev.id])).rejects.toThrow(/append-only/);
    await expect(admin.query('truncate community_customer_publications')).rejects.toThrow();
    // another revision cannot borrow this evidence
    const other = await closed.create(author, { kind: 'status', body: `Borrower about the market stalls ${run}`, contentLocale: 'en' });
    const [{ id: otherRev }] = await q("select r.id from community_customer_post_revisions r join community_customer_posts p on p.id=r.post_id where p.handle=$1", [other.handle]);
    await expect(admin.query("update community_customer_post_revisions set status='approved', decided_at=now(), decision_basis='direct', publication_id=$2 where id=$1", [otherRev, ev.id])).rejects.toThrow(/own PASS evidence/);
    // the human path is unchanged
    await closed.decide(moderator, otherRev, { approve: true });
    expect((await q('select decision_basis from community_customer_post_revisions where id=$1', [otherRev]))[0].decision_basis).toBe('human');
  });

  it('erasing a customer removes their posts and direct-publication evidence together (no orphan, no blocked erasure), while direct evidence deletion is refused', async () => {
    const id = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id as string;
    await new CommunityProfilesService(buildDb(admin) as never).upsertOwn(id, { displayName: `erase ${run}`, discoverable: true });
    const r = await direct.create(id, { kind: 'status', body: `A post that will be erased with its owner ${run}`, contentLocale: 'en' });
    expect(r.state).toBe('published');
    const [{ id: evId }] = await q('select e.id from community_customer_publications e join community_customer_posts p on p.id=e.post_id where p.handle=$1', [r.handle]);
    await expect(admin.query('delete from community_customer_publications where id=$1', [evId])).rejects.toThrow(/append-only/);
    await admin.query('delete from customers where id=$1', [id]);
    expect((await q('select count(*)::int n from community_customer_publications where id=$1', [evId]))[0].n).toBe(0);
    expect((await q('select count(*)::int n from community_customer_posts where handle=$1', [r.handle]))[0].n).toBe(0);
  });
});
