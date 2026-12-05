import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { customerPostVisibleTo } from './community-visibility';
import { emitCommunityNotification } from './community-notifications.service';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');

/**
 * COM-LIVE-05/19: likes on customer posts. A like needs the post to be visible to the liker under the shared visibility predicate (so a
 * hidden, blocked, removed or unpublished post is a generic 404 and never confirms existence). One active like per customer and post is
 * enforced by the primary key; a repeated or concurrent like is a no-op. The count is always derived from the rows.
 */
export class CommunityLikesService {
  constructor(private readonly db: Executor) {}

  private async resolveVisible(customerId: string, handle: string): Promise<string> {
    if (!HANDLE.test(handle)) throw NOT_FOUND();
    const r = await this.db.execute(sql`select cp.id from community_customer_posts cp where cp.handle = ${handle} and ${customerPostVisibleTo(customerId, 'cp')}`);
    const row = r.rows[0] as { id: string } | undefined;
    if (!row) throw NOT_FOUND();
    return row.id;
  }

  private async count(postId: string): Promise<number> {
    const r = await this.db.execute(sql`select count(*)::int as n from community_customer_post_likes where post_id = ${postId}::uuid`);
    return Number((r.rows[0] as { n: number }).n);
  }

  async like(customerId: string, handle: string): Promise<{ liked: true; likeCount: number }> {
    const postId = await this.resolveVisible(customerId, handle);
    await this.db.execute(sql`insert into community_customer_post_likes (customer_id, post_id) values (${customerId}::uuid, ${postId}::uuid) on conflict do nothing`);
    const a = await this.db.execute(sql`select author_customer_id from community_customer_posts where id = ${postId}::uuid`);
    const author = (a.rows[0] as { author_customer_id: string } | undefined)?.author_customer_id;
    if (author) await emitCommunityNotification(this.db, { recipientId: author, actorId: customerId, kind: 'post_like', subjectKind: 'post', subjectHandle: handle, dedupeKey: `like:${postId}:${customerId}` });
    return { liked: true, likeCount: await this.count(postId) };
  }

  /** Always allowed for the liker's own like (even if the post later became hidden) so they can retract it; idempotent. */
  async unlike(customerId: string, handle: string): Promise<{ liked: false; likeCount: number }> {
    if (!HANDLE.test(handle)) throw NOT_FOUND();
    const r = await this.db.execute(sql`select id from community_customer_posts where handle = ${handle}`);
    const row = r.rows[0] as { id: string } | undefined;
    if (!row) throw NOT_FOUND();
    await this.db.execute(sql`delete from community_customer_post_likes where customer_id = ${customerId}::uuid and post_id = ${row.id}::uuid`);
    return { liked: false, likeCount: await this.count(row.id) };
  }
}
