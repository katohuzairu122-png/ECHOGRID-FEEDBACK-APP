import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { customerPostVisibleTo } from './community-visibility';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');

/**
 * COM-LIVE-07/20 in-app reshare of an original customer post. The post must be visible to the sharer under the shared predicate (hidden,
 * blocked, removed or withdrawn content is a generic 404, so a reshare can never expose it), the sharer must be a discoverable active member
 * (resharing is public presence), and a customer cannot reshare their own post. There is no recipient and no text: nothing private, nothing
 * new to moderate. One reshare per customer and post; repeats and concurrent requests are no-ops.
 */
export class CommunityResharesService {
  constructor(private readonly db: Executor) {}

  private async count(postId: string): Promise<number> {
    const r = await this.db.execute(sql`select count(*)::int n from community_customer_reshares where post_id = ${postId}::uuid`);
    return Number((r.rows[0] as { n: number }).n);
  }

  async share(customerId: string, handle: string): Promise<{ shared: true; shareCount: number }> {
    if (!HANDLE.test(handle)) throw NOT_FOUND();
    const post = await this.db.execute(sql`select cp.id, cp.author_customer_id from community_customer_posts cp where cp.handle = ${handle} and ${customerPostVisibleTo(customerId, 'cp')}`);
    const row = post.rows[0] as { id: string; author_customer_id: string } | undefined;
    if (!row) throw NOT_FOUND();
    if (row.author_customer_id === customerId) throw new AppError('You cannot reshare your own post.', 400, 'COMMUNITY_SELF_SHARE');
    const me = await this.db.execute(sql`
      select 1 from community_customer_profiles pf join customers c on c.id = pf.customer_id where pf.customer_id = ${customerId}::uuid and pf.discoverable and c.anonymized_at is null and c.status = 'active'`);
    if (me.rows.length === 0) throw new AppError('Create a discoverable Community profile first.', 403, 'COMMUNITY_PROFILE_REQUIRED');
    await this.db.execute(sql`insert into community_customer_reshares (sharer_customer_id, post_id) values (${customerId}::uuid, ${row.id}::uuid) on conflict do nothing`);
    return { shared: true, shareCount: await this.count(row.id) };
  }

  /** A sharer can always retract their own reshare, even if the original has since been hidden. Idempotent. */
  async unshare(customerId: string, handle: string): Promise<{ shared: false; shareCount: number }> {
    if (!HANDLE.test(handle)) throw NOT_FOUND();
    const r = await this.db.execute(sql`select id from community_customer_posts where handle = ${handle}`);
    const row = r.rows[0] as { id: string } | undefined;
    if (!row) throw NOT_FOUND();
    await this.db.execute(sql`delete from community_customer_reshares where sharer_customer_id = ${customerId}::uuid and post_id = ${row.id}::uuid`);
    return { shared: false, shareCount: await this.count(row.id) };
  }
}
