import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { InMemoryAssetStore } from '../../src/assets/asset-store';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityCustomerPostsService } from '../../src/community/community-customer-posts.service';
import { CommunityCustomerMediaService } from '../../src/community/community-customer-media.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';

/** COM-LIVE-09: customer media is validated, customer-scoped, pre-moderated and hidden with its post. Synthetic data and an in-memory store. */
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...type.split('').map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const png = (w: number, h: number, extra: number[][] = []) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...extra.flat(), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
const exif = chunk('tEXt', 'Comment\0GPS 51.5,-0.12'.split('').map((c) => c.charCodeAt(0)));

describe.skipIf(!process.env.DATABASE_URL)('Customer media (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let store: InMemoryAssetStore; let media: CommunityCustomerMediaService; let posts: CommunityCustomerPostsService; let social: CommunityProfilesService;
  let feed: ReturnType<typeof createNetworkFeedSource>; let moderator: string; let post: string; let postRowId: string;
  type K = 'owner' | 'reader' | 'other'; const c = {} as Record<K, string>;
  const q = async (text: string, v: unknown[] = []) => (await admin.query(text, v)).rows;
  const feedItem = async (viewer: string, tag: string) => (await feed.listVisible({ customerId: viewer, cursor: null, limit: 50, filter: 'all', includeBusinessPosts: false, includeCustomerPosts: true })).items.find((i) => i.body.includes(tag));
  const tag = `M-${run}`;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never; store = new InMemoryAssetStore();
    media = new CommunityCustomerMediaService(db, store); posts = new CommunityCustomerPostsService(db); social = new CommunityProfilesService(db); feed = createNetworkFeedSource(buildDb(admin));
    moderator = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`cm-mod-${run}@example.test`]))[0].id;
    for (const k of ['owner', 'reader', 'other'] as const) { c[k] = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id; await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: true }); }
    post = (await posts.create(c.owner, { kind: 'status', body: `Photo post ${tag}`, contentLocale: 'en' })).handle;
    const rev = (await posts.queue(100) as Array<{ revision_id: string; handle: string }>).find((r) => r.handle === post)!;
    await posts.decide(moderator, rev.revision_id, { approve: true });
    postRowId = (await q('SELECT id FROM community_customer_posts WHERE handle=$1', [post]))[0].id;
  });
  afterAll(async () => { await admin.end(); });

  it('rejects other people\'s posts, bad bytes, fake types and oversized or tiny images', async () => {
    await expect(media.upload(c.other, post, png(100, 100), 'image/png')).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(media.upload(c.owner, post, new Uint8Array([1, 2, 3, 4]), 'image/png')).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
    await expect(media.upload(c.owner, post, png(100, 100), 'image/jpeg')).rejects.toMatchObject({ code: 'MEDIA_INVALID' }); // declared type must match the bytes
    await expect(media.upload(c.owner, post, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml')).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
    await expect(media.upload(c.owner, post, png(8, 8), 'image/png')).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
    await expect(media.upload(c.owner, post, new Uint8Array(4 * 1024 * 1024), 'image/png')).rejects.toMatchObject({ code: 'MEDIA_TOO_LARGE' });
  });

  it('pending media is private to its owner and absent from the feed; approval publishes it; metadata is stripped', async () => {
    const { handle } = await media.upload(c.owner, post, png(200, 200, [exif]), 'image/png');
    const row = (await q('SELECT storage_key, state FROM community_customer_media WHERE handle=$1', [handle]))[0];
    expect(row.state).toBe('pending');
    expect(await media.listOwn(c.owner)).toEqual(expect.arrayContaining([{ postHandle: post, handle, state: 'pending' }]));
    expect(await media.listOwn(c.reader)).toEqual([]);
    expect(row.storage_key.startsWith(`cm-${c.owner}/`)).toBe(true);
    const stored = await store.get({ businessId: `cm-${c.owner}`, assetId: row.storage_key.split('/')[1] });
    expect(new TextDecoder('latin1').decode(stored!.bytes)).not.toContain('GPS');
    expect((await media.content(c.owner, handle)).contentType).toBe('image/png');
    await expect(media.content(c.reader, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect((await feedItem(c.reader, tag))?.mediaHandle).toBeUndefined();
    const queued = (await media.queue(100) as Array<{ media_id: string; handle: string }>).find((m) => m.handle === handle)!;
    expect((await media.moderatorContent(handle)).bytes.byteLength).toBeGreaterThan(0);
    expect(JSON.stringify(queued)).not.toMatch(/owner|customer|email|phone/i);
    await media.decide(moderator, queued.media_id, { approve: true });
    expect(await media.listOwn(c.owner)).toEqual(expect.arrayContaining([{ postHandle: post, handle, state: 'approved' }]));
    expect(await media.listOwn(c.reader)).toEqual([]);
    expect((await feedItem(c.reader, tag))?.mediaHandle).toBe(handle);
    expect((await media.content(c.reader, handle)).bytes.byteLength).toBeGreaterThan(0);
    await expect(media.decide(moderator, queued.media_id, { approve: true })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('blocks, opt-out and post removal hide the image; the database refuses cross-owner attachment and content edits', async () => {
    const handle = (await q("SELECT handle FROM community_customer_media WHERE post_id=$1 AND state='approved'", [postRowId]))[0].handle as string;
    await social.block(c.reader, c.owner);
    await expect(media.content(c.reader, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.unblock(c.reader, c.owner);
    await social.upsertOwn(c.owner, { displayName: `owner ${run}`, discoverable: false });
    await expect(media.content(c.reader, handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.upsertOwn(c.owner, { displayName: `owner ${run}`, discoverable: true });
    expect((await media.content(c.reader, handle)).bytes.byteLength).toBeGreaterThan(0);
    await expect(q("INSERT INTO community_customer_media (handle, owner_customer_id, post_id, storage_key, content_type, byte_size, sha256, width, height) VALUES ($1,$2,$3,'k','image/png',1,$4,1,1)",
      [crypto.randomUUID().replace(/-/g, '').slice(0, 22).padEnd(22, 'z'), c.other, postRowId, 'a'.repeat(64)])).rejects.toThrow();
    await expect(q("UPDATE community_customer_media SET sha256=$2 WHERE handle=$1", [handle, 'b'.repeat(64)])).rejects.toThrow();
    await expect(q('TRUNCATE community_customer_media CASCADE')).rejects.toThrow();
  });

  it('a replacement retires the old image, concurrent uploads leave one live image, and rejection or removal deletes the bytes', async () => {
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => media.upload(c.owner, post, png(120 + i, 120), 'image/png')));
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect((await q("SELECT count(*)::int n FROM community_customer_media WHERE post_id=$1 AND state IN ('pending','approved')", [postRowId]))[0].n).toBe(1);
    const live = (await q("SELECT id, handle, storage_key FROM community_customer_media WHERE post_id=$1 AND state='pending'", [postRowId]))[0];
    await expect(media.decide(moderator, live.id, { approve: false, reasonCode: 'nonsense' as never })).rejects.toThrow();
    await media.decide(moderator, live.id, { approve: false, reasonCode: 'spam_or_duplicate' });
    expect(await store.exists({ businessId: `cm-${c.owner}`, assetId: live.storage_key.split('/')[1] })).toBe(false);
    await expect(media.content(c.owner, live.handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect((await feedItem(c.reader, tag))?.mediaHandle).toBeUndefined();
    await media.upload(c.owner, post, png(150, 150), 'image/png');
    await media.removeOwn(c.owner, post);
    await expect(media.removeOwn(c.owner, post)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });
});
