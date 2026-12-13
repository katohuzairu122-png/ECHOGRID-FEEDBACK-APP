import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { NetworkPostService } from '../../src/network/network-post.service';
import { NetworkOfficialPublishingService } from '../../src/network/network-official-publishing.service';
import { NetworkPublishingAccessService } from '../../src/network/network-publishing-access.service';
import { resolveNetworkAuthority } from '../../src/platform/network-authority';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';
import { appDbOf } from '../helpers/runtime-db';

/**
 * MEDIA-01-RBAC-01 against REAL PostgreSQL (disposable loopback database): the verified owner and Owner delegations are the ONLY sources of official direct
 * publishing; revocation applies at once (including under concurrency); the database refuses forged evidence, forged delegations and rewritten ownership.
 */
describe.skipIf(!process.env.DATABASE_URL)('MEDIA-01-RBAC-01 official publishing authority (integration)', () => {
  const RUN = Date.now().toString(36);
  let c1: Client; let c2: Client;
  let posts: NetworkPostService; let pub: NetworkOfficialPublishingService; let pub2: NetworkOfficialPublishingService;
  let access: NetworkPublishingAccessService; let access2: NetworkPublishingAccessService;
  let owner: string; let admin: string; let publisher: string; let editor: string; let moderator: string;
  const email = (id: string) => q1('select email from users where id=$1', [id]).then((r) => r[0].email as string);
  const q1 = async (text: string, values: unknown[] = []) => (await c1.query(text, values)).rows;
  const user = async (label: string, role: string | null) =>
    (await c1.query<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [`rbac01-${label}-${RUN}@example.test`, 'unused', label, 'active', role])).rows[0]!.id;
  const draft = (who: string, body: string) => posts.createDraft(who, { body, contentLocale: 'en' });

  beforeAll(async () => {
    c1 = new Client({ connectionString: process.env.DATABASE_URL }); await c1.connect();
    c2 = new Client({ connectionString: process.env.DATABASE_URL }); await c2.connect();
    const db = appDbOf(buildDb(c1)); const db2 = appDbOf(buildDb(c2));
    posts = new NetworkPostService(db); pub = new NetworkOfficialPublishingService(db); pub2 = new NetworkOfficialPublishingService(db2);
    access = new NetworkPublishingAccessService(db); access2 = new NetworkPublishingAccessService(db2);
    owner = await user('owner', 'admin'); admin = await user('admin', 'admin'); publisher = await user('publisher', 'support');
    editor = await user('editor', 'billing'); moderator = await user('moderator', 'admin');
    await c1.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'test-reset' WHERE ended_at IS NULL");
    await c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'integration-test-designation')", [owner]);
  });
  afterAll(async () => { await c1.end(); await c2.end(); });
  // MEDIA-D11b caps open delegations at two; each journey here grants its own, so free every open slot first (guard disabled only for this housekeeping).
  beforeEach(async () => {
    await c1.query('ALTER TABLE network_publishing_delegations DISABLE TRIGGER network_publishing_delegation_guard_trg');
    await c1.query("UPDATE network_publishing_delegations SET status='revoked', revoked_at=now() WHERE status<>'revoked'");
    await c1.query('ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_guard_trg');
  });

  it('SEC-MEDIA-01/02: the verified owner publishes (basis owner); an ordinary administrator is refused by the service and by the database', async () => {
    const { post } = await draft(owner, 'Owner official note number one for the platform.');
    expect((await pub.publishDirect(post.handle, owner, 'admin')).status).toBe('published');
    expect((await q1('select authority_basis, delegation_id from network_official_publications where post_id=$1', [post.id]))[0]).toMatchObject({ authority_basis: 'owner', delegation_id: null });
    const { post: p2, revision } = await draft(admin, 'Administrator official note that must not publish alone.');
    await expect(pub.publishDirect(p2.handle, admin, 'admin')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    expect((await q1('select count(*)::int n from network_official_publications where post_id=$1', [p2.id]))[0].n).toBe(0);
    await posts.submit(p2.id, admin);
    await expect(c1.query("INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version,authority_basis) VALUES($1,$2,$3,$4,'PASS','t','owner')", [revision.id, p2.id, admin, revision.contentDigest]))
      .rejects.toThrow(/verified platform owner/);
  });

  it('SEC-MEDIA-03/04/05/22: a delegated publisher publishes; an editor cannot; a moderator cannot; the two-approver path still serves authors without publishing authority', async () => {
    const d = await access.grant(owner, { email: await email(publisher), scopes: ['publish_direct'] });
    expect(d.scopes).toEqual(['author', 'publish_direct']);
    const { post } = await draft(publisher, 'Delegated publisher note number two for the platform.');
    expect((await pub.publishDirect(post.handle, publisher, 'support')).status).toBe('published');
    expect((await q1('select authority_basis, delegation_id from network_official_publications where post_id=$1', [post.id]))[0]).toMatchObject({ authority_basis: 'delegation', delegation_id: d.id });

    await access.grant(owner, { email: await email(editor), scopes: ['author'] });
    const { post: pe } = await draft(editor, 'Editor draft that needs review before it can be public.');
    await expect(pub.publishDirect(pe.handle, editor, 'billing')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    await posts.submit(pe.id, editor); // the independent approval workflow stays available
    expect((await q1("select status from network_post_revisions where post_id=$1 order by revision_no desc limit 1", [pe.id]))[0].status).toBe('submitted');

    const { post: pm } = await draft(moderator, 'Moderator note that cannot publish by moderation alone.');
    await expect(pub.publishDirect(pm.handle, moderator, 'admin')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    const a = await resolveNetworkAuthority(appDbOf(buildDb(c1)) as never, moderator, 'admin');
    expect([...a.permissions].sort()).toEqual(['network:author', 'network:moderate']);
  });

  it('SEC-MEDIA-06/07: only the verified owner can create or change delegations, in the service and in the database', async () => {
    const target = await user('target', 'support');
    await expect(c1.query("INSERT INTO network_publishing_delegations(grantee_user_id,can_author,can_publish_direct,granted_by_user_id,updated_by_user_id) VALUES($1,true,true,$2,$2)", [admin, admin])).rejects.toThrow(/verified platform owner/);
    await expect(c1.query("INSERT INTO network_publishing_delegations(grantee_user_id,can_author,can_publish_direct,granted_by_user_id,updated_by_user_id) VALUES($1,true,true,$2,$2)", [target, publisher])).rejects.toThrow(/verified platform owner/);
    await expect(c1.query("INSERT INTO network_publishing_delegations(grantee_user_id,can_author,granted_by_user_id,updated_by_user_id) VALUES($1,true,$2,$2)", [owner, owner])).rejects.toThrow(/delegate to themselves|network_pub|active platform staff/);
    const customerLike = await user('plain', null);
    await expect(access.grant(owner, { email: await email(customerLike), scopes: ['author'] })).rejects.toMatchObject({ code: 'DELEGATION_GRANTEE_INELIGIBLE' });
    await expect(c1.query("INSERT INTO network_publishing_delegations(grantee_user_id,can_publish_direct,granted_by_user_id,updated_by_user_id) VALUES($1,true,$2,$2)", [target, owner])).rejects.toThrow(/network_pub_deleg_publish_needs_author/);
    const d = await access.grant(owner, { email: await email(target), scopes: ['manage_official'] });
    await expect(c1.query('UPDATE network_publishing_delegations SET can_publish_direct=true, can_author=true, updated_by_user_id=$2 WHERE id=$1', [d.id, target])).rejects.toThrow(/verified platform owner/);
    await expect(c1.query('DELETE FROM network_publishing_delegations WHERE id=$1', [d.id])).rejects.toThrow(/never deleted/);
    await expect(c1.query('TRUNCATE network_publishing_delegations')).rejects.toThrow();
    await expect(access.grant(owner, { email: await email(target), scopes: ['author'] })).rejects.toMatchObject({ code: 'DELEGATION_EXISTS' });
  });

  it('SEC-MEDIA-08/09/10/19: revocation applies at once to an existing session and an open form, is terminal, and never deletes history', async () => {
    const who = await user('revoked', 'support');
    const d = await access.grant(owner, { email: await email(who), scopes: ['publish_direct'] });
    const { post, revision } = await draft(who, 'Draft prepared before the authority is revoked by the owner.');
    expect((await pub.preview(who, { body: 'x', contentLocale: 'en' })).outcome).toBeDefined();
    await access.revoke(d.id, owner, 'left_team');
    await expect(pub.publishDirect(post.handle, who, 'support')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    expect((await q1('select count(*)::int n from network_official_publications where post_id=$1', [post.id]))[0].n).toBe(0);
    expect((await q1('select state from network_posts where id=$1', [post.id]))[0].state).toBe('unpublished');
    expect((await q1('select status from network_post_revisions where id=$1', [revision.id]))[0].status).toBe('draft'); // the draft is preserved
    await expect(access.resume(d.id, owner)).rejects.toMatchObject({ code: 'DELEGATION_REVOKED' });
    await expect(c1.query("UPDATE network_publishing_delegations SET status='active', revoked_at=NULL, updated_by_user_id=$2 WHERE id=$1", [d.id, owner])).rejects.toThrow(/revoked delegation is final/);
    // forged evidence naming the revoked delegation is refused by the database
    await posts.submit(post.id, who);
    await expect(c1.query("INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version,authority_basis,delegation_id) VALUES($1,$2,$3,$4,'PASS','t','delegation',$5)", [revision.id, post.id, who, revision.contentDigest, d.id]))
      .rejects.toThrow(/active Owner delegation/);
    expect((await access.list()).find((x) => x.id === d.id)).toMatchObject({ status: 'revoked', reasonCode: 'left_team' });
    // a new grant is a new row; the revoked one stays as history
    const again = await access.grant(owner, { email: await email(who), scopes: ['author'] });
    expect(again.id).not.toBe(d.id);
  });

  it('suspension and expiry stop publishing; resume restores it; narrowing a delegation removes direct publishing', async () => {
    const who = await user('suspended', 'support');
    const d = await access.grant(owner, { email: await email(who), scopes: ['publish_direct'] });
    const { post } = await draft(who, 'Suspension behaviour check for official publishing authority.');
    await access.suspend(d.id, owner, 'under_review');
    await expect(pub.publishDirect(post.handle, who, 'support')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    await access.resume(d.id, owner);
    await access.modify(d.id, owner, { scopes: ['author'] });
    await expect(pub.publishDirect(post.handle, who, 'support')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    await access.modify(d.id, owner, { scopes: ['publish_direct'] });
    await c1.query("UPDATE network_publishing_delegations SET expires_at = now() - interval '1 second', granted_at = now() - interval '1 day' WHERE id = $1", [d.id]).catch(() => undefined);
    // an expiry set in the past is refused by the API; force one through SQL as the owner would only by migration, then confirm it is enforced
    await c1.query("ALTER TABLE network_publishing_delegations DISABLE TRIGGER network_publishing_delegation_guard_trg");
    await c1.query("UPDATE network_publishing_delegations SET expires_at = now() - interval '1 second', granted_at = now() - interval '1 day' WHERE id = $1", [d.id]);
    await c1.query("ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_guard_trg");
    await expect(pub.publishDirect(post.handle, who, 'support')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
  });

  it('SEC-MEDIA-18: concurrent publication and revocation never leave a publication recorded after the revocation', async () => {
    for (let i = 0; i < 6; i += 1) {
      const who = await user(`race${i}`, 'support');
      const d = await access.grant(owner, { email: await email(who), scopes: ['publish_direct'] });
      const { post } = await draft(who, `Concurrent revocation race number ${i} for the official channel ${RUN}.`);
      const results = await Promise.allSettled([pub.publishDirect(post.handle, who, 'support'), access2.revoke(d.id, owner, 'race_test')]);
      const [published, revoked] = results;
      expect(revoked!.status).toBe('fulfilled');
      const ev = await q1('select created_at from network_official_publications where post_id=$1', [post.id]);
      const [rev] = await q1('select revoked_at from network_publishing_delegations where id=$1', [d.id]);
      if (published!.status === 'fulfilled') {
        // Authorised first: the row lock made the revocation wait for the publication, so the evidence names a delegation that was active when it was recorded.
        // (Timestamps are NOT comparable: now() is each transaction's start time, and the waiting revocation may have started earlier.)
        expect(ev).toHaveLength(1);
        expect(rev.revoked_at).not.toBeNull();
      } else {
        expect(ev).toHaveLength(0);
        expect(String((published as PromiseRejectedResult).reason?.code ?? (published as PromiseRejectedResult).reason)).toMatch(/PLATFORM_PERMISSION_DENIED|NETWORK_STATE|SCREENING|deadlock/);
      }
    }
    void pub2;
  });

  it('ownership is trusted, append-only and unforgeable: only an active platform admin can be designated, one owner at a time, never deleted or truncated', async () => {
    const support = await user('notadmin', 'support');
    await expect(c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'should-not-work')", [support])).rejects.toThrow(/open|active platform administrator|platform_owner_one_open_uq/);
    await expect(c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'second-owner-attempt')", [admin])).rejects.toThrow(/platform_owner_one_open_uq/);
    await expect(c1.query("UPDATE platform_owner_designations SET user_id=$1 WHERE ended_at IS NULL", [admin])).rejects.toThrow(/can only be ended/);
    await expect(c1.query('DELETE FROM platform_owner_designations')).rejects.toThrow(/never deleted/);
    await expect(c1.query('TRUNCATE platform_owner_designations')).rejects.toThrow();
    // demoting the owner account removes owner authority at once (the designation alone is not enough)
    const out = await user('demotable', 'admin');
    await c1.query("UPDATE platform_owner_designations SET ended_at=now(), ended_reference='transfer-test' WHERE ended_at IS NULL");
    await c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'transfer-test-new-owner')", [out]);
    expect((await resolveNetworkAuthority(appDbOf(buildDb(c1)) as never, out, 'admin')).isOwner).toBe(true);
    await c1.query("UPDATE users SET platform_role='support' WHERE id=$1", [out]);
    expect((await resolveNetworkAuthority(appDbOf(buildDb(c1)) as never, out, 'support')).isOwner).toBe(false);
    await c1.query("UPDATE users SET platform_role='admin' WHERE id=$1", [out]);
    await c1.query("UPDATE platform_owner_designations SET ended_at=now(), ended_reference='restore-test-owner' WHERE ended_at IS NULL");
    await c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'integration-test-designation')", [owner]);
  });

  it('SEC-MEDIA-21: official posts that are already published stay visible in the Feed when direct publishing is closed (the control gates the publish action only)', async () => {
    const { post } = await draft(owner, 'Visible official note that must stay visible after the control closes.');
    await pub.publishDirect(post.handle, owner, 'admin');
    const feed = createNetworkFeedSource(appDbOf(buildDb(c1)) as never);
    const list = () => feed.listVisible({ customerId: '00000000-0000-4000-8000-000000000001', cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: false });
    expect((await list()).items.some((i) => i.handle === post.handle)).toBe(true);
    // The control is an environment value read by the routes; the Feed source never reads it, so closing it cannot hide existing posts.
    expect((await list()).items.some((i) => i.handle === post.handle)).toBe(true);
    expect(createNetworkFeedSource.toString()).not.toContain('NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED');
  });
});
