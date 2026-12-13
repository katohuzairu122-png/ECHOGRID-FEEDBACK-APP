import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { newNetworkHandle } from '../network/network-post';
import { NETWORK_REASON_CODES } from '../db/schema/network-posts';
import type { AssetStore } from '../assets/asset-store';
import { sha256Hex } from '../assets/asset-store';
import { prepareImageUpload } from '../assets/image-prepare';
import { maxBytesFor } from '../assets/image-validation';
import { customerPostVisibleTo } from './community-visibility';
import { emitCommunityNotification } from './community-notifications.service';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
const handleOf = (h: string) => { if (!HANDLE.test(h)) throw NOT_FOUND(); return h; };

/** The existing validator's per-file safety profile (an OD-34 technical cap, not a commercial allowance). No new numeric limit is introduced here. */
export const CUSTOMER_MEDIA_PROFILE = 'illustration' as const;
export const maxCustomerMediaBytes = () => maxBytesFor(CUSTOMER_MEDIA_PROFILE);
/** Customer objects live under their own owner token, so a customer path can never equal a business asset path. */
export const ownerToken = (customerId: string) => `cm-${customerId}`;

export const decisionSchema = z.union([
  z.object({ approve: z.literal(true) }).strict(),
  z.object({ approve: z.literal(false), reasonCode: z.enum(NETWORK_REASON_CODES) }).strict(),
]);

/**
 * COM-LIVE-09 customer media. One image per customer post, validated from its BYTES by the existing image validator, stripped of metadata, stored in a
 * customer-scoped object path and recorded without any byte content. Pre-moderated: nobody but the owner sees it until a platform moderator approves it, and
 * everything that hides the post (block, suspension, opt-out, removal) hides the image, because the content read reuses the post visibility predicate.
 */
export class CommunityCustomerMediaService {
  constructor(private readonly db: Executor, private readonly store: AssetStore) {}

  private async dropObject(customerId: string, id: string) {
    await this.store.delete({ businessId: ownerToken(customerId), assetId: id }).catch(() => undefined);
  }

  async upload(customerId: string, postHandle: string, rawBytes: Uint8Array, declaredType: string): Promise<{ handle: string; state: 'pending' }> {
    const post = await this.db.execute(sql`
      select p.id from community_customer_posts p join customers c on c.id = p.author_customer_id and c.anonymized_at is null and c.status = 'active'
       where p.handle = ${handleOf(postHandle)} and p.author_customer_id = ${customerId}::uuid and p.state in ('pending','published')`);
    const postId = (post.rows[0] as { id: string } | undefined)?.id;
    if (!postId) throw NOT_FOUND();
    if (rawBytes.byteLength > maxCustomerMediaBytes()) throw new AppError('This image is too large.', 422, 'MEDIA_TOO_LARGE');
    const prepared = prepareImageUpload(rawBytes, declaredType, CUSTOMER_MEDIA_PROFILE);
    if (!prepared.ok) throw new AppError('This image cannot be accepted.', 422, 'MEDIA_INVALID', { problem: prepared.problem });
    const { bytes, verdict } = prepared;
    const sha = await sha256Hex(bytes);
    const id = crypto.randomUUID();
    const handle = newNetworkHandle();
    const key = `${ownerToken(customerId)}/${id}`;
    // Replace: retire the live image first (one live image per post), then insert; a concurrent upload loses on the unique index with a clear conflict.
    const old = await this.db.execute(sql`update community_customer_media set state = 'removed', decided_at = now() where post_id = ${postId}::uuid and state in ('pending','approved') returning id`);
    try {
      await this.db.execute(sql`
        insert into community_customer_media (id, handle, owner_customer_id, post_id, storage_key, content_type, byte_size, sha256, width, height)
        values (${id}::uuid, ${handle}, ${customerId}::uuid, ${postId}::uuid, ${key}, ${verdict.contentType}, ${verdict.byteSize}, ${sha}, ${verdict.width}, ${verdict.height})`);
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === '23505') throw new AppError('An image upload for this post is already in progress.', 409, 'MEDIA_CONFLICT');
      throw e;
    }
    try {
      await this.store.put({ businessId: ownerToken(customerId), assetId: id }, bytes, verdict.contentType);
    } catch (e) {
      await this.db.execute(sql`update community_customer_media set state = 'removed', decided_at = now() where id = ${id}::uuid`); // never a live row without bytes
      throw e;
    }
    for (const r of old.rows as Array<{ id: string }>) await this.dropObject(customerId, r.id);
    return { handle, state: 'pending' };
  }

  /** Only the session owner's live pictures on their own editable posts. No storage keys or foreign identities. */
  async listOwn(customerId: string) {
    const r = await this.db.execute(sql`
      select p.handle as "postHandle", m.handle, m.state
        from community_customer_media m
        join community_customer_posts p on p.id = m.post_id and p.author_customer_id = m.owner_customer_id
        join customers c on c.id = m.owner_customer_id and c.status = 'active' and c.anonymized_at is null
       where m.owner_customer_id = ${customerId}::uuid and m.state in ('pending','approved')
         and p.state in ('pending','published')
       order by m.created_at desc, m.id desc limit 100`);
    return r.rows;
  }

  async removeOwn(customerId: string, postHandle: string): Promise<{ removed: true }> {
    const r = await this.db.execute(sql`
      update community_customer_media m set state = 'removed', decided_at = now()
        from community_customer_posts p
       where p.id = m.post_id and p.handle = ${handleOf(postHandle)} and m.owner_customer_id = ${customerId}::uuid and m.state in ('pending','approved') returning m.id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    for (const x of r.rows as Array<{ id: string }>) await this.dropObject(customerId, x.id);
    return { removed: true };
  }

  /** The image bytes for a viewer: the owner sees their own pending or approved image; everyone else only an approved image of a post they can see. */
  async content(viewerId: string, mediaHandle: string) {
    const r = await this.db.execute(sql`
      select m.id, m.owner_customer_id, m.sha256, m.content_type from community_customer_media m
        join community_customer_posts cp on cp.id = m.post_id
       where m.handle = ${handleOf(mediaHandle)}
         and ((m.owner_customer_id = ${viewerId}::uuid and m.state in ('pending','approved'))
              or (m.state = 'approved' and ${customerPostVisibleTo(viewerId, 'cp')}))`);
    return this.read(r.rows[0] as MediaRef | undefined);
  }

  private async read(row: MediaRef | undefined) {
    if (!row) throw NOT_FOUND();
    const obj = await this.store.get({ businessId: ownerToken(row.owner_customer_id), assetId: row.id });
    if (!obj) throw NOT_FOUND();
    if (obj.checksum !== row.sha256) throw new AppError('Image storage failed.', 500, 'STORAGE_FAILED'); // the registry checksum is the source of truth
    return { bytes: obj.bytes, contentType: row.content_type };
  }

  /** Moderator view of a pending or approved image (any state a moderator may need), by media handle. */
  async moderatorContent(mediaHandle: string) {
    const r = await this.db.execute(sql`select id, owner_customer_id, sha256, content_type from community_customer_media where handle = ${handleOf(mediaHandle)} and state in ('pending','approved')`);
    return this.read(r.rows[0] as MediaRef | undefined);
  }

  async queue(limit = 25) {
    const r = await this.db.execute(sql`
      select m.id as media_id, m.handle, m.content_type, m.width, m.height, m.byte_size, m.created_at, cp.handle as post_handle
        from community_customer_media m join community_customer_posts cp on cp.id = m.post_id
       where m.state = 'pending' order by m.created_at asc limit ${Math.min(Math.max(limit, 1), 100)}`);
    return r.rows;
  }

  async decide(moderatorUserId: string, mediaId: string, decision: z.infer<typeof decisionSchema>): Promise<{ state: 'approved' | 'rejected' }> {
    if (!z.string().uuid().safeParse(mediaId).success) throw NOT_FOUND();
    const d = decisionSchema.parse(decision);
    const r = d.approve
      ? await this.db.execute(sql`update community_customer_media set state = 'approved', decided_by = ${moderatorUserId}::uuid, decided_at = now() where id = ${mediaId}::uuid and state = 'pending' returning id, owner_customer_id, handle`)
      : await this.db.execute(sql`update community_customer_media set state = 'rejected', reason_code = ${d.reasonCode}, decided_by = ${moderatorUserId}::uuid, decided_at = now() where id = ${mediaId}::uuid and state = 'pending' returning id, owner_customer_id, handle`);
    const row = r.rows[0] as { id: string; owner_customer_id: string; handle: string } | undefined;
    if (!row) throw NOT_FOUND();
    if (!d.approve) await this.dropObject(row.owner_customer_id, row.id);
    await emitCommunityNotification(this.db, { recipientId: row.owner_customer_id, kind: 'moderation_outcome', subjectKind: 'media', subjectHandle: row.handle, outcome: d.approve ? 'approved' : 'rejected', dedupeKey: `mod:media:${row.id}:${d.approve ? 'approved' : 'rejected'}` });
    return { state: d.approve ? 'approved' : 'rejected' };
  }
}
type MediaRef = { id: string; owner_customer_id: string; sha256: string; content_type: string };
