import { sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import type { Bindings } from '../config/env';
import type { PlatformRole } from '../db/schema/users';
import { resolveNetworkAuthority } from '../platform/network-authority';
import { sha256Hex } from '../assets/asset-store';
import { AppError } from '../lib/errors';
import { prepareOfficialMedia } from './official-media-preflight';
import { screenQuarantinedOfficialMedia } from './official-media-processing';
import { officialMediaAdapters } from './official-media-provider';

const missing = () => new AppError('Not found.', 404, 'NOT_FOUND');
const conflict = () => new AppError('Remove the existing attachment or refresh the draft.', 409, 'MEDIA_ATTACHMENT_CONFLICT');
const unavailable = () => new AppError('Official media service is unavailable.', 503, 'MEDIA_UNAVAILABLE');
type Scope = { revision_id: string; content_digest: string; post_id: string; author_user_id: string };
type Attachment = { id: string; content_type: string; checksum: string; byte_size: number; duration_ms: number | null; stored_at: Date | null };
export function officialMediaQuota(env: Bindings): number | null {
  const n = Number(env.OFFICIAL_MEDIA_STORAGE_LIMIT_BYTES);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export function officialMediaEnabled(env: Bindings): boolean {
  return env.NETWORK_OFFICIAL_ATTACHMENTS_ENABLED === 'true' && !!env.OFFICIAL_MEDIA_BUCKET &&
    !!env.OFFICIAL_MEDIA_PROCESSOR && officialMediaQuota(env) !== null;
}
const objectKey = (id: string) => 'official/screened/' + id;
const dto = (a: Attachment) => ({ id: a.id, contentType: a.content_type, durationMs: a.duration_ms, byteSize: a.byte_size, stored: a.stored_at !== null });

/** Lock parent then revision, matching the publication service. Identity always comes from session. */
async function ownDraft(db: Db, handle: string, actor: string, lock: boolean): Promise<Scope> {
  const post = (await db.execute(sql`select id from network_posts where handle=${handle} and content_class='official' and author_user_id=${actor}::uuid and state in ('unpublished','published') ${lock ? sql`for update` : sql``}`)).rows[0] as { id: string } | undefined;
  if (!post) throw missing();
  const r = (await db.execute(sql`select id as revision_id, content_digest, post_id, created_by as author_user_id from network_post_revisions
    where post_id=${post.id}::uuid and created_by=${actor}::uuid and status='draft' ${lock ? sql`for update` : sql``}`)).rows[0] as Scope | undefined;
  if (!r) throw missing();
  return r;
}
async function selected(db: Db, revisionId: string): Promise<Attachment | undefined> {
  return (await db.execute(sql`select id,content_type,checksum,byte_size,duration_ms,stored_at from network_official_attachments
    where revision_id=${revisionId}::uuid and detached_at is null`)).rows[0] as Attachment | undefined;
}
async function assertAuthor(db: Db, actor: string, role: PlatformRole) {
  const authority = await resolveNetworkAuthority(db as unknown as Parameters<typeof resolveNetworkAuthority>[0], actor, role, { lock: true });
  if (!authority.permissions.has('network:author')) throw new AppError('Author authority required.', 403, 'PLATFORM_PERMISSION_DENIED');
}
export class OfficialAttachmentService {
  constructor(private db: Database, private env: Bindings) {}
  async get(handle: string, actor: string) {
    const draft = await ownDraft(this.db, handle, actor, false);
    const a = await selected(this.db, draft.revision_id);
    return a ? dto(a) : null;
  }
  async attach(handle: string, actor: string, role: PlatformRole, request: Request) {
    if (!officialMediaEnabled(this.env)) throw unavailable();
    const quota = officialMediaQuota(this.env)!;
    const draft = await ownDraft(this.db, handle, actor, false);
    if (await selected(this.db, draft.revision_id)) throw conflict();
    const { bytes, verdict } = await prepareOfficialMedia(request);
    const scope = { revisionId: draft.revision_id, authorUserId: actor, contentDigest: draft.content_digest };
    const { processor, moderator } = officialMediaAdapters(this.env.OFFICIAL_MEDIA_PROCESSOR!);
    const screened = await screenQuarantinedOfficialMedia(scope, {
      bytes, checksum: verdict.sha256, contentType: verdict.contentType, byteSize: bytes.byteLength, readyForPublication: false,
    }, processor, moderator);

    // Durable reservation precedes object write. Failed or detached reservations still consume
    // quota until a governed retention process is approved; a crash cannot hide storage usage.
    const reservation = await this.db.transaction(async tx => {
      await assertAuthor(tx, actor, role);
      const current = await ownDraft(tx, handle, actor, true);
      if (current.revision_id !== draft.revision_id || current.content_digest !== draft.content_digest || await selected(tx, current.revision_id)) throw conflict();
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('official-media-storage-quota'))`);
      const used = (await tx.execute(sql`select coalesce(sum(byte_size),0)::text as used from network_official_attachments`)).rows[0] as { used: string };
      if (BigInt(used.used) + BigInt(screened.bytes.byteLength) > BigInt(quota)) throw new AppError('Official media storage limit reached.', 409, 'MEDIA_QUOTA_REACHED');
      await tx.execute(sql`insert into network_official_media(revision_id,author_user_id,content_digest,checksum,content_type,byte_size)
        values(${draft.revision_id}::uuid,${actor}::uuid,${draft.content_digest},${verdict.sha256},${verdict.contentType},${bytes.byteLength}) on conflict do nothing`);
      const input = (await tx.execute(sql`select id from network_official_media where revision_id=${draft.revision_id}::uuid and author_user_id=${actor}::uuid and content_digest=${draft.content_digest} and checksum=${verdict.sha256}`)).rows[0] as { id: string };
      return (await tx.execute(sql`insert into network_official_attachments(revision_id,input_id,checksum,content_type,byte_size,duration_ms,policy_version)
        values(${draft.revision_id}::uuid,${input.id}::uuid,${screened.outputSha256},${screened.contentType},${screened.bytes.byteLength},${screened.durationMs},${screened.policyVersion})
        returning id,content_type,checksum,byte_size,duration_ms,stored_at`)).rows[0] as Attachment;
    });
    try {
      await this.env.OFFICIAL_MEDIA_BUCKET!.put(objectKey(reservation.id), screened.bytes, {
        httpMetadata: { contentType: screened.contentType }, customMetadata: { sha256: screened.outputSha256 },
      });
    } catch { throw unavailable(); }
    return this.db.transaction(async tx => {
      await assertAuthor(tx, actor, role);
      const current = await ownDraft(tx, handle, actor, true);
      if (current.revision_id !== draft.revision_id || current.content_digest !== draft.content_digest) throw conflict();
      const a = (await tx.execute(sql`update network_official_attachments set stored_at=now() where id=${reservation.id}::uuid and stored_at is null and detached_at is null
        returning id,content_type,checksum,byte_size,duration_ms,stored_at`)).rows[0] as Attachment | undefined;
      if (!a) throw conflict();
      return dto(a);
    });
  }
  async detach(handle: string, actor: string, role: PlatformRole) {
    return this.db.transaction(async tx => {
      await assertAuthor(tx, actor, role);
      const draft = await ownDraft(tx, handle, actor, true);
      await tx.execute(sql`update network_official_attachments set detached_at=now() where revision_id=${draft.revision_id}::uuid and detached_at is null`);
      return { detached: true };
    });
  }
}

/** Retrieval checks the exact attachment, revision and current visibility, then verifies the stored bytes. */
export async function readOfficialAttachment(db: Database, env: Bindings, id: string, audience: 'feed' | 'moderator' | { author: string }) {
  if (!officialMediaEnabled(env)) throw missing();
  const visibility = audience === 'feed'
    ? sql`p.state='published' and p.expires_at>now() and p.live_revision_id=r.id and r.status='approved'`
    : audience === 'moderator' ? sql`r.status='submitted' and p.state in ('unpublished','published')`
      : sql`r.status='draft' and p.author_user_id=${audience.author}::uuid and p.state in ('unpublished','published')`;
  const a = (await db.execute(sql`select a.id,a.content_type,a.checksum,a.byte_size,a.duration_ms,a.stored_at
    from network_official_attachments a join network_post_revisions r on r.id=a.revision_id
    join network_posts p on p.id=r.post_id join network_official_media m on m.id=a.input_id and m.content_digest=r.content_digest
    where a.id=${id}::uuid and a.detached_at is null and a.stored_at is not null and p.content_class='official' and ${visibility}`)).rows[0] as Attachment | undefined;
  if (!a) throw missing();
  const object = await env.OFFICIAL_MEDIA_BUCKET!.get(objectKey(a.id));
  if (!object || object.customMetadata?.sha256 !== a.checksum || object.httpMetadata?.contentType !== a.content_type) throw missing();
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (bytes.byteLength !== a.byte_size || await sha256Hex(bytes) !== a.checksum) throw missing();
  return { bytes, contentType: a.content_type };
}
