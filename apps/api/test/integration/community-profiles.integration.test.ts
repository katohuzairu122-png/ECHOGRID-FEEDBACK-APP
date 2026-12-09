import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';

/** COM-LIVE-15/16/17/21: profiles, opt-in discoverability, search, follows, blocks (synthetic customers only). */
describe.skipIf(!process.env.DATABASE_URL)('Community profiles, follows and blocks (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let svc: CommunityProfilesService;
  type K = 'viewer' | 'ana' | 'ben' | 'hidden' | 'banned' | 'blocker';
  const id = {} as Record<K, string>;
  const mk = async (key: K, status = 'active') => {
    id[key] = (await admin.query('INSERT INTO customers (status) VALUES ($1) RETURNING id', [status])).rows[0].id;
  };
  const reject = async (p: Promise<unknown>, code: string) => { await expect(p).rejects.toMatchObject({ code }); };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    svc = new CommunityProfilesService(buildDb(admin) as never);
    for (const k of ['viewer', 'ana', 'ben', 'hidden', 'banned', 'blocker'] as const) await mk(k, k === 'banned' ? 'banned' : 'active');
    await svc.upsertOwn(id.viewer, { displayName: `Viewer ${run}` });
    await svc.upsertOwn(id.ana, { displayName: `Zed Ana ${run}`, bio: 'hi', discoverable: true });
    await svc.upsertOwn(id.ben, { displayName: `Zed Ben ${run}`, discoverable: true });
    await svc.upsertOwn(id.hidden, { displayName: `Zed Hidden ${run}` });
    await svc.upsertOwn(id.banned, { displayName: `Zed Banned ${run}`, discoverable: true });
    await svc.upsertOwn(id.blocker, { displayName: `Zed Blocker ${run}`, discoverable: true });
  });
  afterAll(async () => { await admin.end(); });

  it('discoverability is opt-in and an update without the flag keeps it', async () => {
    expect((await svc.getOwn(id.hidden)).discoverable).toBe(false);
    await svc.upsertOwn(id.ana, { displayName: `Zed Ana ${run}`, bio: 'hello' });
    expect((await svc.getOwn(id.ana)).discoverable).toBe(true);
  });

  it('rejects contact fields, long bio and invalid avatar', async () => {
    await expect(svc.upsertOwn(id.viewer, { displayName: 'x', phone: '+1' } as never)).rejects.toThrow();
    await expect(svc.upsertOwn(id.viewer, { displayName: 'x', bio: 'a'.repeat(161) })).rejects.toThrow();
    await expect(svc.upsertOwn(id.viewer, { displayName: 'x', avatarKey: 'http://evil' })).rejects.toThrow();
  });

  it('search finds only discoverable, active, other customers, with pagination', async () => {
    const all = await svc.search(id.viewer, `Zed`, { limit: 1 });
    expect(all.items).toHaveLength(1);
    expect(all.nextCursor).not.toBeNull();
    const names: string[] = [];
    let cursor: string | null = null;
    do { const p = await svc.search(id.viewer, `${run}`, { limit: 1, cursor }); names.push(...p.items.map((i) => i.displayName)); cursor = p.nextCursor; } while (cursor);
    expect(names.some((n) => n.includes('Hidden'))).toBe(false);
    expect(names.some((n) => n.includes('Banned'))).toBe(false);
    expect(names.some((n) => n.startsWith('Viewer'))).toBe(false);
    expect(names).toEqual(expect.arrayContaining([`Zed Ana ${run}`, `Zed Ben ${run}`]));
    expect((await svc.search(id.viewer, '%')).items).toHaveLength(0);
    await expect(svc.search(id.viewer, 'Zed', { cursor: 'garbage!' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('follow: no self, no duplicates, not hidden/banned; unfollow idempotent; no contact data in profile', async () => {
    await reject(svc.follow(id.viewer, id.viewer), 'COMMUNITY_SELF_FOLLOW');
    await reject(svc.follow(id.viewer, id.hidden), 'COMMUNITY_NOT_FOUND');
    await reject(svc.follow(id.viewer, id.banned), 'COMMUNITY_NOT_FOUND');
    await Promise.all([svc.follow(id.viewer, id.ana), svc.follow(id.viewer, id.ana)]);
    const n = (await admin.query('SELECT count(*)::int n FROM community_customer_follows WHERE follower_id=$1', [id.viewer])).rows[0].n;
    expect(n).toBe(1);
    const prof = await svc.getProfile(id.viewer, id.ana);
    expect(prof).toMatchObject({ followerCount: 1, viewerFollows: true, isSelf: false });
    expect(Object.keys(prof).join()).not.toMatch(/phone|email|birthday|fullName/i);
    expect(await svc.followingIds(id.viewer)).toEqual([id.ana]);
    await svc.unfollow(id.viewer, id.ana); await svc.unfollow(id.viewer, id.ana);
    expect(await svc.followingIds(id.viewer)).toEqual([]);
  });

  it('non-discoverable profile is invisible to others but visible to its owner', async () => {
    await reject(svc.getProfile(id.viewer, id.hidden), 'COMMUNITY_NOT_FOUND');
    expect((await svc.getProfile(id.hidden, id.hidden)).isSelf).toBe(true);
  });

  it('blocking hides both ways, removes follows, prevents re-follow; unblock restores', async () => {
    await svc.follow(id.viewer, id.blocker); await svc.follow(id.blocker, id.viewer).catch(() => undefined);
    await svc.upsertOwn(id.viewer, { displayName: `Viewer ${run}`, discoverable: true });
    await svc.follow(id.blocker, id.viewer);
    await svc.block(id.blocker, id.viewer);
    expect((await admin.query('SELECT count(*)::int n FROM community_customer_follows WHERE follower_id IN ($1,$2) AND followee_id IN ($1,$2)', [id.viewer, id.blocker])).rows[0].n).toBe(0);
    await reject(svc.getProfile(id.viewer, id.blocker), 'COMMUNITY_NOT_FOUND');
    await reject(svc.getProfile(id.blocker, id.viewer), 'COMMUNITY_NOT_FOUND');
    await reject(svc.follow(id.viewer, id.blocker), 'COMMUNITY_NOT_FOUND');
    await reject(svc.follow(id.blocker, id.viewer), 'COMMUNITY_NOT_FOUND');
    expect((await svc.search(id.viewer, `Blocker ${run}`)).items).toHaveLength(0);
    await reject(svc.block(id.viewer, id.viewer), 'COMMUNITY_SELF_BLOCK');
    await svc.unblock(id.blocker, id.viewer);
    await svc.follow(id.viewer, id.blocker);
    expect(await svc.followingIds(id.viewer)).toEqual([id.blocker]);
  });

  it('COMMUNITY-FINAL-01: lists who the viewer follows and has blocked, paged, viewer-scoped, hiding names of people who left discovery', async () => {
    const lister = (await admin.query('INSERT INTO customers (status) VALUES ($1) RETURNING id', ['active'])).rows[0].id as string;
    const other = (await admin.query('INSERT INTO customers (status) VALUES ($1) RETURNING id', ['active'])).rows[0].id as string;
    await svc.upsertOwn(lister, { displayName: `Lister ${run}` });
    await svc.follow(lister, id.ana); await svc.follow(lister, id.ben);
    await svc.block(lister, id.blocker);
    const first = await svc.listFollowing(lister, { limit: 1 });
    expect(first.items).toHaveLength(1); expect(first.nextCursor).not.toBeNull();
    const second = await svc.listFollowing(lister, { limit: 1, cursor: first.nextCursor });
    expect(new Set([...first.items, ...second.items].map((i) => i.customerId))).toEqual(new Set([id.ana, id.ben]));
    expect(second.nextCursor).toBeNull();
    expect((await svc.listBlocked(lister)).items.map((i) => i.customerId)).toEqual([id.blocker]);
    expect((await svc.listBlocked(lister)).items[0]!.displayName).toBe(`Zed Blocker ${run}`);
    // Nobody else sees these relationships.
    expect((await svc.listFollowing(other)).items).toEqual([]);
    expect((await svc.listBlocked(other)).items).toEqual([]);
    // A followed person who stops being discoverable stays unfollowable but their name is withheld.
    await svc.upsertOwn(id.ana, { displayName: `Zed Ana ${run}`, discoverable: false });
    const after = await svc.listFollowing(lister);
    expect(after.items.find((i) => i.customerId === id.ana)).toMatchObject({ displayName: null, bio: null });
    // A banned person never appears in the following list; unfollow and unblock then empty the lists.
    await admin.query('INSERT INTO community_customer_follows (follower_id, followee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [lister, id.banned]);
    expect((await svc.listFollowing(lister)).items.some((i) => i.customerId === id.banned)).toBe(false);
    await svc.unfollow(lister, id.ana); await svc.unfollow(lister, id.ben); await svc.unblock(lister, id.blocker);
    expect((await svc.listFollowing(lister)).items).toEqual([]);
    expect((await svc.listBlocked(lister)).items).toEqual([]);
    await svc.upsertOwn(id.ana, { displayName: `Zed Ana ${run}`, discoverable: true });
    await expect(svc.listFollowing(lister, { cursor: 'garbage!' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
