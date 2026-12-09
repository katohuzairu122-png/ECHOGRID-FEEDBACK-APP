import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { emitCommunityNotification } from './community-notifications.service';

type Executor = Pick<Database, 'execute'>;

export const PROFILE_BIO_MAX = 160;
export const SEARCH_MAX_LIMIT = 30;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');

/** Strict: unknown keys (contact fields, customerId) are rejected. The avatar is a built-in catalogue key only. */
export const profileInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(60),
    bio: z.string().trim().max(PROFILE_BIO_MAX).nullable().optional(),
    avatarKey: z.string().regex(/^[a-z]{2,24}$/).nullable().optional(),
    discoverable: z.boolean().optional(),
  })
  .strict();
export type ProfileInput = z.infer<typeof profileInputSchema>;

export type PublicProfile = {
  customerId: string;
  displayName: string;
  bio: string | null;
  avatarKey: string | null;
  followerCount: number;
  followingCount: number;
  viewerFollows: boolean;
  isSelf: boolean;
};

/** A customer may take part only while active (suspension end honoured, as lib/customer-access does). */
const ACTIVE = (alias: string) =>
  sql.raw(`${alias}.anonymized_at is null and (${alias}.status = 'active' or (${alias}.status = 'suspended' and ${alias}.suspended_until is not null and ${alias}.suspended_until <= now()))`);
/** Neither direction of a block may exist between the viewer and the target. */
const NOT_BLOCKED = (viewer: string, target: string) => sql`not exists (
  select 1 from community_customer_blocks bl
   where (bl.blocker_id = ${viewer}::uuid and bl.blocked_id = ${sql.raw(target)})
      or (bl.blocker_id = ${sql.raw(target)} and bl.blocked_id = ${viewer}::uuid))`;

const encodeCursor = (name: string, id: string) => Buffer.from(JSON.stringify([name, id])).toString('base64url');
function decodeCursor(cursor: string | null | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/.test(v[1])) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
}

/**
 * COM-LIVE-15/16/17: Community customer profiles, discovery and one-way customer follows. Every read is viewer-scoped from the
 * session customer; discoverability is explicit opt-in; blocks and non-active customers are invisible; nothing here returns
 * contact data and nothing grants messaging.
 */
export class CommunityProfilesService {
  constructor(private readonly db: Executor) {}

  async getOwn(customerId: string) {
    const r = await this.db.execute(sql`
      select display_name, bio, avatar_key, discoverable from community_customer_profiles where customer_id = ${customerId}::uuid`);
    const row = r.rows[0] as { display_name: string; bio: string | null; avatar_key: string | null; discoverable: boolean } | undefined;
    return row
      ? { displayName: row.display_name, bio: row.bio, avatarKey: row.avatar_key, discoverable: row.discoverable }
      : { displayName: null, bio: null, avatarKey: null, discoverable: false };
  }

  /** Create or update the session customer's own Community profile. discoverable stays false unless explicitly set true. */
  async upsertOwn(customerId: string, input: ProfileInput) {
    const p = profileInputSchema.parse(input);
    await this.db.execute(sql`
      insert into community_customer_profiles (customer_id, display_name, bio, avatar_key, discoverable)
      values (${customerId}::uuid, ${p.displayName}, ${p.bio ?? null}, ${p.avatarKey ?? null}, ${p.discoverable ?? false})
      on conflict (customer_id) do update set display_name = excluded.display_name, bio = excluded.bio, avatar_key = excluded.avatar_key,
        discoverable = case when ${p.discoverable === undefined} then community_customer_profiles.discoverable else excluded.discoverable end,
        updated_at = now()`);
    return this.getOwn(customerId);
  }

  /** The profile is visible to others only when discoverable, active and unblocked; the owner always sees their own. */
  async getProfile(viewerId: string, targetId: string): Promise<PublicProfile> {
    const r = await this.db.execute(sql`
      select p.customer_id, p.display_name, p.bio, p.avatar_key,
             (select count(*)::int from community_customer_follows f where f.followee_id = p.customer_id) as follower_count,
             (select count(*)::int from community_customer_follows f where f.follower_id = p.customer_id) as following_count,
             exists (select 1 from community_customer_follows f where f.follower_id = ${viewerId}::uuid and f.followee_id = p.customer_id) as viewer_follows
        from community_customer_profiles p join customers c on c.id = p.customer_id
       where p.customer_id = ${targetId}::uuid
         and (p.customer_id = ${viewerId}::uuid
              or (p.discoverable and (${ACTIVE('c')}) and ${NOT_BLOCKED(viewerId, 'p.customer_id')}))`);
    const row = r.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw NOT_FOUND();
    return {
      customerId: row.customer_id as string,
      displayName: row.display_name as string,
      bio: (row.bio as string | null) ?? null,
      avatarKey: (row.avatar_key as string | null) ?? null,
      followerCount: Number(row.follower_count),
      followingCount: Number(row.following_count),
      viewerFollows: Boolean(row.viewer_follows),
      isSelf: row.customer_id === viewerId,
    };
  }

  /** Name search over discoverable, active, unblocked customers (never the viewer). Keyset-paginated. */
  async search(viewerId: string, query: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const q = query.trim().slice(0, 60);
    if (q.length < 2) return { items: [], nextCursor: null };
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), SEARCH_MAX_LIMIT);
    const cur = decodeCursor(opts.cursor);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    return this.page(viewerId, sql`p.display_name ilike ${like} escape '\\'`, cur, limit);
  }

  /** Suggestions: discoverable customers the viewer does not yet follow. */
  async suggestions(viewerId: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), SEARCH_MAX_LIMIT);
    return this.page(
      viewerId,
      sql`not exists (select 1 from community_customer_follows f where f.follower_id = ${viewerId}::uuid and f.followee_id = p.customer_id)`,
      decodeCursor(opts.cursor),
      limit,
    );
  }

  private async page(viewerId: string, extra: ReturnType<typeof sql>, cur: [string, string] | null, limit: number) {
    const r = await this.db.execute(sql`
      select p.customer_id, p.display_name, p.bio, p.avatar_key,
             exists (select 1 from community_customer_follows f where f.follower_id = ${viewerId}::uuid and f.followee_id = p.customer_id) as viewer_follows
        from community_customer_profiles p join customers c on c.id = p.customer_id
       where p.discoverable and p.customer_id <> ${viewerId}::uuid and (${ACTIVE('c')}) and ${NOT_BLOCKED(viewerId, 'p.customer_id')}
         and ${extra}
         ${cur ? sql`and (p.display_name, p.customer_id) > (${cur[0]}, ${cur[1]}::uuid)` : sql``}
       order by p.display_name, p.customer_id
       limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const more = rows.length > limit;
    const slice = more ? rows.slice(0, limit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map((row) => ({
        customerId: row.customer_id as string,
        displayName: row.display_name as string,
        bio: (row.bio as string | null) ?? null,
        avatarKey: (row.avatar_key as string | null) ?? null,
        viewerFollows: Boolean(row.viewer_follows),
      })),
      nextCursor: more && last ? encodeCursor(last.display_name as string, last.customer_id as string) : null,
    };
  }

  /** One-way follow. Rejects self, suspended/banned or blocked targets and targets that are not discoverable; duplicates are idempotent. */
  async follow(followerId: string, targetId: string): Promise<{ following: true }> {
    if (followerId === targetId) throw new AppError('You cannot follow yourself.', 400, 'COMMUNITY_SELF_FOLLOW');
    const ok = await this.db.execute(sql`
      select 1 from community_customer_profiles p join customers c on c.id = p.customer_id
       where p.customer_id = ${targetId}::uuid and p.discoverable and (${ACTIVE('c')}) and ${NOT_BLOCKED(followerId, 'p.customer_id')}`);
    if (ok.rows.length === 0) throw NOT_FOUND();
    await this.db.execute(sql`
      insert into community_customer_follows (follower_id, followee_id) values (${followerId}::uuid, ${targetId}::uuid) on conflict do nothing`);
    await emitCommunityNotification(this.db, { recipientId: targetId, actorId: followerId, kind: 'new_follower', dedupeKey: `follow:${followerId}` });
    return { following: true };
  }

  /** Always allowed (even after a block or suspension) so a relationship can be ended; idempotent. */
  async unfollow(followerId: string, targetId: string): Promise<{ following: false }> {
    await this.db.execute(sql`delete from community_customer_follows where follower_id = ${followerId}::uuid and followee_id = ${targetId}::uuid`);
    return { following: false };
  }

  /** COM-LIVE-21: blocking removes follows in both directions at once. */
  async block(blockerId: string, targetId: string) {
    if (blockerId === targetId) throw new AppError('You cannot block yourself.', 400, 'COMMUNITY_SELF_BLOCK');
    const exists = await this.db.execute(sql`select 1 from customers where id = ${targetId}::uuid`);
    if (exists.rows.length === 0) throw NOT_FOUND();
    await this.db.execute(sql`insert into community_customer_blocks (blocker_id, blocked_id) values (${blockerId}::uuid, ${targetId}::uuid) on conflict do nothing`);
    await this.db.execute(sql`delete from community_customer_follows
      where (follower_id = ${blockerId}::uuid and followee_id = ${targetId}::uuid) or (follower_id = ${targetId}::uuid and followee_id = ${blockerId}::uuid)`);
    // A block also retracts likes either party left on the other's posts, so no reaction survives across the block.
    await this.db.execute(sql`delete from community_customer_post_likes l using community_customer_posts p
      where l.post_id = p.id and ((l.customer_id = ${blockerId}::uuid and p.author_customer_id = ${targetId}::uuid)
                               or (l.customer_id = ${targetId}::uuid and p.author_customer_id = ${blockerId}::uuid))`);
    await this.db.execute(sql`delete from community_customer_reshares r using community_customer_posts p
      where r.post_id = p.id and ((r.sharer_customer_id = ${blockerId}::uuid and p.author_customer_id = ${targetId}::uuid)
                               or (r.sharer_customer_id = ${targetId}::uuid and p.author_customer_id = ${blockerId}::uuid))`);
    return { blocked: true as const };
  }

  async unblock(blockerId: string, targetId: string) {
    await this.db.execute(sql`delete from community_customer_blocks where blocker_id = ${blockerId}::uuid and blocked_id = ${targetId}::uuid`);
    return { blocked: false as const };
  }

  /**
   * COMMUNITY-FINAL-01: the people the viewer follows, so a follow can be ended from one place. Active, unblocked people only. A person who has
   * since turned discovery off keeps an unfollow control but their name and bio are withheld (displayName null).
   */
  async listFollowing(viewerId: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    return this.relationshipPage('follow', viewerId, opts);
  }

  /** The people the viewer has blocked, so a block can be undone. Names are shown only while the blocked person is still discoverable. */
  async listBlocked(viewerId: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    return this.relationshipPage('block', viewerId, opts);
  }

  private async relationshipPage(kind: 'follow' | 'block', viewerId: string, opts: { limit?: number | undefined; cursor?: string | null | undefined }) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), SEARCH_MAX_LIMIT);
    const cur = decodeCursor(opts.cursor);
    const follow = kind === 'follow';
    const r = await this.db.execute(sql`
      select t.target_id, (case when p.discoverable then p.display_name end) as display_name, (case when p.discoverable then p.bio end) as bio
        from (${follow
          ? sql`select f.followee_id as target_id from community_customer_follows f join customers c on c.id = f.followee_id
                 where f.follower_id = ${viewerId}::uuid and (${ACTIVE('c')}) and ${NOT_BLOCKED(viewerId, 'f.followee_id')}`
          : sql`select b.blocked_id as target_id from community_customer_blocks b where b.blocker_id = ${viewerId}::uuid`}) t
        left join community_customer_profiles p on p.customer_id = t.target_id
       ${cur ? sql`where t.target_id > ${cur[1]}::uuid` : sql``}
       order by t.target_id
       limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const more = rows.length > limit;
    const slice = more ? rows.slice(0, limit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map((row) => ({
        customerId: row.target_id as string,
        displayName: (row.display_name as string | null) ?? null,
        bio: (row.bio as string | null) ?? null,
      })),
      nextCursor: more && last ? encodeCursor('', last.target_id as string) : null,
    };
  }

  /** Authoritative relationship read for the Following feed (COM-LIVE-18): customers the viewer follows who are still visible to them. */
  async followingIds(viewerId: string): Promise<string[]> {
    const r = await this.db.execute(sql`
      select f.followee_id from community_customer_follows f join customers c on c.id = f.followee_id
       where f.follower_id = ${viewerId}::uuid and (${ACTIVE('c')}) and ${NOT_BLOCKED(viewerId, 'f.followee_id')}`);
    return (r.rows as Array<{ followee_id: string }>).map((x) => x.followee_id);
  }
}
