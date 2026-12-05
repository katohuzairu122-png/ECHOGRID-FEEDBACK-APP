import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { newNetworkHandle } from '../network/network-post';
import { COMMENT_MAX_BODY } from '../db/schema/community-comments';
import { commentVisibleTo, customerPostVisibleTo } from './community-visibility';
import { emitCommunityNotification } from './community-notifications.service';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
const handleOf = (h: string) => { if (!HANDLE.test(h)) throw NOT_FOUND(); return h; };

/** True when the text holds a C0 control character other than tab, line feed or carriage return (or DEL). */
const hasControlCharacter = (v: string): boolean => {
  for (const ch of v) {
    const n = ch.codePointAt(0) ?? 0;
    if (n <= 0x08 || n === 0x0b || n === 0x0c || (n >= 0x0e && n <= 0x1f) || n === 0x7f) return true;
  }
  return false;
};
const text = z.string().trim().min(1).max(COMMENT_MAX_BODY).refine((v) => !/[<>]/.test(v) && !hasControlCharacter(v), 'plain text only');
export const createCommentSchema = z.object({ body: text, parentHandle: z.string().regex(HANDLE).optional() }).strict();
export const editCommentSchema = z.object({ body: text }).strict();

const encodeCursor = (t: string, id: string) => Buffer.from(JSON.stringify([t, id])).toString('base64url');
function decodeCursor(cursor?: string | null): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v[0]) && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/.test(v[1])) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
}

export type CommentDto = { handle: string; authorId: string; authorName: string; body: string; edited: boolean; createdAt: string; replyCount: number | null; mine: boolean };

/**
 * COM-LIVE-06 public comments and one-level replies on customer posts. Every read and write first requires the parent post to be visible to the
 * viewer (shared predicate), so hidden, blocked, removed or unpublished posts are generic 404s. There is no private thread, recipient or
 * mention-to-message path: a comment is public text attached to exactly one post.
 */
export class CommunityCommentsService {
  constructor(private readonly db: Executor) {}

  private async visiblePost(viewerId: string, postHandle: string): Promise<string> {
    const r = await this.db.execute(sql`select cp.id from community_customer_posts cp where cp.handle = ${handleOf(postHandle)} and ${customerPostVisibleTo(viewerId, 'cp')}`);
    const row = r.rows[0] as { id: string } | undefined;
    if (!row) throw NOT_FOUND();
    return row.id;
  }

  async create(customerId: string, postHandle: string, input: z.infer<typeof createCommentSchema>): Promise<{ handle: string }> {
    const p = createCommentSchema.parse(input);
    const postId = await this.visiblePost(customerId, postHandle);
    const me = await this.db.execute(sql`
      select 1 from community_customer_profiles pf join customers c on c.id = pf.customer_id where pf.customer_id = ${customerId}::uuid and c.anonymized_at is null and c.status = 'active'`);
    if (me.rows.length === 0) throw new AppError('Create a Community profile first.', 403, 'COMMUNITY_PROFILE_REQUIRED');
    let parentId: string | null = null;
    let parentAuthor: string | null = null;
    if (p.parentHandle) {
      const parent = await this.db.execute(sql`
        select cm.id, cm.author_customer_id from community_customer_post_comments cm
         where cm.handle = ${p.parentHandle} and cm.post_id = ${postId}::uuid and cm.parent_comment_id is null and ${commentVisibleTo(customerId, 'cm')}`);
      const row = parent.rows[0] as { id: string; author_customer_id: string } | undefined;
      if (!row) throw NOT_FOUND();
      parentId = row.id;
      parentAuthor = row.author_customer_id;
    }
    const handle = newNetworkHandle();
    await this.db.execute(sql`
      insert into community_customer_post_comments (handle, post_id, parent_comment_id, author_customer_id, body)
      values (${handle}, ${postId}::uuid, ${parentId}::uuid, ${customerId}::uuid, ${p.body})`);
    const a = await this.db.execute(sql`select author_customer_id from community_customer_posts where id = ${postId}::uuid`);
    const postAuthor = (a.rows[0] as { author_customer_id: string } | undefined)?.author_customer_id;
    if (parentAuthor) await emitCommunityNotification(this.db, { recipientId: parentAuthor, actorId: customerId, kind: 'comment_reply', subjectKind: 'comment', subjectHandle: handle, dedupeKey: `reply:${handle}` });
    if (postAuthor && postAuthor !== parentAuthor) await emitCommunityNotification(this.db, { recipientId: postAuthor, actorId: customerId, kind: 'post_comment', subjectKind: 'comment', subjectHandle: handle, dedupeKey: `comment:${handle}` });
    return { handle };
  }

  private rowToDto(row: Record<string, unknown>, viewerId: string): CommentDto {
    return {
      handle: row.handle as string,
      authorId: row.author_customer_id as string,
      authorName: row.display_name as string,
      body: row.body as string,
      edited: row.edited_at !== null,
      createdAt: new Date(row.created_at as string).toISOString(),
      replyCount: row.reply_count === null || row.reply_count === undefined ? null : Number(row.reply_count),
      mine: row.author_customer_id === viewerId,
    };
  }

  private async page(viewerId: string, where: ReturnType<typeof sql>, withReplyCount: boolean, opts: { limit?: number | undefined; cursor?: string | null | undefined }) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select cm.handle, cm.author_customer_id, cm.body, cm.edited_at, cm.created_at, pf.display_name,
             to_char(cm.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ct, cm.id,
             ${withReplyCount
               ? sql`(select count(*)::int from community_customer_post_comments rp where rp.parent_comment_id = cm.id and ${commentVisibleTo(viewerId, 'rp')}) as reply_count`
               : sql`null::int as reply_count`}
        from community_customer_post_comments cm join community_customer_profiles pf on pf.customer_id = cm.author_customer_id
       where ${where} and ${commentVisibleTo(viewerId, 'cm')}
         ${cur ? sql`and (cm.created_at, cm.id) > (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by cm.created_at asc, cm.id asc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return { items: slice.map((x) => this.rowToDto(x, viewerId)), nextCursor: rows.length > limit && last ? encodeCursor(last.ct as string, last.id as string) : null };
  }

  /** Top-level comments, oldest first, each with its visible reply count. */
  async list(viewerId: string, postHandle: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const postId = await this.visiblePost(viewerId, postHandle);
    return this.page(viewerId, sql`cm.post_id = ${postId}::uuid and cm.parent_comment_id is null`, true, opts);
  }

  async listReplies(viewerId: string, commentHandle: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const c = await this.db.execute(sql`
      select cm.id, cm.post_id from community_customer_post_comments cm
       where cm.handle = ${handleOf(commentHandle)} and cm.parent_comment_id is null and ${commentVisibleTo(viewerId, 'cm')}`);
    const row = c.rows[0] as { id: string; post_id: string } | undefined;
    if (!row) throw NOT_FOUND();
    const post = await this.db.execute(sql`select 1 from community_customer_posts cp where cp.id = ${row.post_id}::uuid and ${customerPostVisibleTo(viewerId, 'cp')}`);
    if (post.rows.length === 0) throw NOT_FOUND();
    return this.page(viewerId, sql`cm.parent_comment_id = ${row.id}::uuid`, false, opts);
  }

  /** Authors may edit only their own published comment. */
  async edit(customerId: string, handle: string, input: z.infer<typeof editCommentSchema>): Promise<{ edited: true }> {
    const p = editCommentSchema.parse(input);
    const r = await this.db.execute(sql`
      update community_customer_post_comments set body = ${p.body}, edited_at = now()
       where handle = ${handleOf(handle)} and author_customer_id = ${customerId}::uuid and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { edited: true };
  }

  /** Authors delete their own comment; its replies disappear with it (hidden through the parent-published rule). */
  async withdraw(customerId: string, handle: string): Promise<{ withdrawn: true }> {
    const r = await this.db.execute(sql`
      update community_customer_post_comments set state = 'withdrawn', state_changed_at = now()
       where handle = ${handleOf(handle)} and author_customer_id = ${customerId}::uuid and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { withdrawn: true };
  }

  /** Platform takedown (used by the moderation queue in COM-LIVE-08). */
  async remove(handle: string): Promise<{ removed: true }> {
    const r = await this.db.execute(sql`
      update community_customer_post_comments set state = 'removed', state_changed_at = now() where handle = ${handleOf(handle)} and state = 'published' returning id, author_customer_id`);
    const row = r.rows[0] as { id: string; author_customer_id: string } | undefined;
    if (!row) throw NOT_FOUND();
    await emitCommunityNotification(this.db, { recipientId: row.author_customer_id, kind: 'moderation_outcome', subjectKind: 'comment', subjectHandle: handleOf(handle), outcome: 'removed', dedupeKey: `mod:comment:${row.id}:removed` });
    return { removed: true };
  }

  /** Derived count of comments and replies a viewer can see on a post (for the feed). */
  async count(viewerId: string, postId: string): Promise<number> {
    const r = await this.db.execute(sql`select count(*)::int n from community_customer_post_comments cm where cm.post_id = ${postId}::uuid and ${commentVisibleTo(viewerId, 'cm')}`);
    return Number((r.rows[0] as { n: number }).n);
  }
}
