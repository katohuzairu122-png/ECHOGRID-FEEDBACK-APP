import { sql } from 'drizzle-orm';
import { commentVisibleTo, customerPostVisibleTo, resharerVisibleTo } from '../community/community-visibility';
import type { Database } from '../db/client';
import type { FeedItemDto, FeedListInput, FeedPageDto, FeedSource } from '../community/community-feed';
import { isUuid } from '../lib/uuid';
import { publishedLogoAssetIdSql, verifiedBusinessSql } from './network-business-identity';

/**
 * The restricted, read-only FeedSource over `network_*` (NETWORK-00 section 4 visibility predicate, official posts):
 * a post is visible only if it is published, its live revision is approved, and it has not expired. The database
 * clock decides expiry. Nothing here reads loyalty, points, feedback, survey, consent or messaging tables, takes a
 * customer id into the query, or writes anything. Pinned post first, then newest first; keyset cursor, no totals.
 */
const CURSOR = /^[A-Za-z0-9_-]{1,200}$/;

type Position = { p: 0 | 1; t: string; i: string };

// Existing cursors contain ISO milliseconds; new ones retain PostgreSQL's six
// fractional digits. Never let Date normalize invalid dates into SQL inputs.
const CURSOR_TIME = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:\d{3})?Z$/;

export function encodeFeedCursor(pos: Position): string {
  return btoa(JSON.stringify(pos)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeFeedCursor(cursor: string): Position | null {
  if (!CURSOR.test(cursor)) return null;
  try {
    const padded = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const value = JSON.parse(atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='))) as Partial<Position>;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if ((value.p !== 0 && value.p !== 1) || typeof value.t !== 'string' || typeof value.i !== 'string') return null;
    if (!CURSOR_TIME.test(value.t) || !isUuid(value.i)) return null;
    const time = new Date(value.t);
    if (Number.isNaN(time.getTime()) || time.toISOString() !== `${value.t.slice(0, 23)}Z`) return null;
    return { p: value.p, t: value.t, i: value.i };
  } catch {
    return null;
  }
}

export function createNetworkFeedSource(db: Database): FeedSource {
  return {
    async listVisible(input: FeedListInput): Promise<FeedPageDto> {
      const position = input.cursor ? decodeFeedCursor(input.cursor) : null;
      if (input.cursor && !position) return { items: [], nextCursor: null };
      const includeBusiness = input.includeBusinessPosts === true;
      const following = input.filter === 'following';
      // "Following" is only about business posts; with distribution closed it is simply empty (never an error that reveals state).
      const includeCustomer = input.includeCustomerPosts === true;
      if (following && !includeBusiness && !includeCustomer) return { items: [], nextCursor: null };

      // One visibility predicate, evaluated in the query and never cached (NETWORK-00 section 4): the post is published with an approved live
      // revision and not expired (database clock). A BUSINESS post is also visible only while distribution is open AND its public profile is
      // published AND its business is active; otherwise it is simply absent, with no signal of why. The customer id is used ONLY to look up the
      // customer's own explicit follows for the Following filter; there is no other personalisation, ranking or profiling.
      const scope = following
        ? sql`p.content_class = 'business'`
        : sql`(p.content_class = 'official' or p.content_class = 'business')`;
      const followFilter = following
        ? sql`and exists (select 1 from network_follows f where f.customer_id = ${input.customerId}::uuid and f.business_id = p.business_id)`
        : sql``;
      // COM-LIVE-04: approved customer posts join the SAME page and cursor. Visible only when published with an approved live revision, the
      // author is active, has a discoverable Community profile and is not blocked either way with the viewer. Following = customer follows.
      const customerBranch = includeCustomer
        ? sql`
        union all
        select cp.id, cp.handle, false as pinned, 'customer'::text as content_class, cp.published_at,
               to_char(cp.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_time,
               cr.body, null::text as link_url, cr.content_locale,
               null::text as business_handle, ab.name as business_name,
               cp.author_customer_id as author_id, prof.display_name as author_name, cp.kind as post_kind,
               (select count(*)::int from community_customer_post_likes lk where lk.post_id = cp.id) as like_count,
               exists (select 1 from community_customer_post_likes lk where lk.post_id = cp.id and lk.customer_id = ${input.customerId}::uuid) as viewer_liked,
               (select count(*)::int from community_customer_post_comments fcm where fcm.post_id = cp.id and ${commentVisibleTo(input.customerId, 'fcm')}) as comment_count,
               null::uuid as shared_by_id, null::text as shared_by_name,
               (select count(*)::int from community_customer_reshares fsh where fsh.post_id = cp.id and ${resharerVisibleTo(input.customerId, 'fsh')}) as share_count,
               exists (select 1 from community_customer_reshares vs where vs.post_id = cp.id and vs.sharer_customer_id = ${input.customerId}::uuid) as viewer_shared,
               (select fm.handle from community_customer_media fm where fm.post_id = cp.id and fm.state = 'approved') as media_handle,
               null::text as image_handle
          from community_customer_posts cp
          join community_customer_post_revisions cr on cr.id = cp.live_revision_id and cr.status = 'approved'
          join community_customer_profiles prof on prof.customer_id = cp.author_customer_id and prof.discoverable
          left join business_public_profiles apr on apr.business_id = cp.business_id and apr.publication_state = 'published'
          left join businesses ab on ab.id = apr.business_id and ab.status = 'active' and not ab.is_deleted and ab.deleted_at is null
         where ${customerPostVisibleTo(input.customerId, 'cp')}
           ${following
             ? sql`and (exists (select 1 from community_customer_follows cf where cf.follower_id = ${input.customerId}::uuid and cf.followee_id = cp.author_customer_id)
                        or cp.author_customer_id = ${input.customerId}::uuid)`
             : sql``}`
        : sql``;
      // COM-LIVE-07/20: reshares of visible customer posts, ordered by when they were shared. Shown only while the ORIGINAL is visible to the
      // viewer and the sharer is a visible member; Following = the viewer follows the sharer or the original author, or shared it themselves.
      const reshareBranch = includeCustomer
        ? sql`
        union all
        select rs.id, cp.handle, false as pinned, 'customer'::text as content_class, rs.created_at as published_at,
               to_char(rs.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_time,
               cr.body, null::text as link_url, cr.content_locale,
               null::text as business_handle, ab.name as business_name,
               cp.author_customer_id as author_id, prof.display_name as author_name, cp.kind as post_kind,
               (select count(*)::int from community_customer_post_likes lk where lk.post_id = cp.id) as like_count,
               exists (select 1 from community_customer_post_likes lk where lk.post_id = cp.id and lk.customer_id = ${input.customerId}::uuid) as viewer_liked,
               (select count(*)::int from community_customer_post_comments fcm where fcm.post_id = cp.id and ${commentVisibleTo(input.customerId, 'fcm')}) as comment_count,
               rs.sharer_customer_id as shared_by_id, sp.display_name as shared_by_name,
               (select count(*)::int from community_customer_reshares fsh where fsh.post_id = cp.id and ${resharerVisibleTo(input.customerId, 'fsh')}) as share_count,
               exists (select 1 from community_customer_reshares vs where vs.post_id = cp.id and vs.sharer_customer_id = ${input.customerId}::uuid) as viewer_shared,
               (select fm.handle from community_customer_media fm where fm.post_id = cp.id and fm.state = 'approved') as media_handle,
               null::text as image_handle
          from community_customer_reshares rs
          join community_customer_posts cp on cp.id = rs.post_id
          join community_customer_post_revisions cr on cr.id = cp.live_revision_id and cr.status = 'approved'
          join community_customer_profiles prof on prof.customer_id = cp.author_customer_id
          join community_customer_profiles sp on sp.customer_id = rs.sharer_customer_id
          left join business_public_profiles apr on apr.business_id = cp.business_id and apr.publication_state = 'published'
          left join businesses ab on ab.id = apr.business_id and ab.status = 'active' and not ab.is_deleted and ab.deleted_at is null
         where ${customerPostVisibleTo(input.customerId, 'cp')} and ${resharerVisibleTo(input.customerId, 'rs')}
           ${following
             ? sql`and (rs.sharer_customer_id = ${input.customerId}::uuid
                        or exists (select 1 from community_customer_follows cf where cf.follower_id = ${input.customerId}::uuid and cf.followee_id in (rs.sharer_customer_id, cp.author_customer_id)))`
             : sql``}`
        : sql``;
      const businessBranch = !following || includeBusiness
        ? sql`
        select p.id, p.handle, p.pinned, p.content_class, p.published_at,
               to_char(p.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_time,
               r.body, r.link_url, r.content_locale,
               pr.profile_handle as business_handle,
               coalesce(t1.display_name, t2.display_name) as business_name,
               null::uuid as author_id, null::text as author_name, null::text as post_kind, null::int as like_count, null::boolean as viewer_liked, null::int as comment_count, null::uuid as shared_by_id, null::text as shared_by_name, null::int as share_count, null::boolean as viewer_shared, null::text as media_handle,
               case when p.content_class = 'business' and exists (select 1 from business_assets ia where ia.id = r.image_asset_id and ia.business_id = p.business_id and ia.kind = 'post_image' and ia.status = 'ready') then p.handle end as image_handle
          from network_posts p
          join network_post_revisions r on r.id = p.live_revision_id and r.status = 'approved'
          left join business_public_profiles pr on pr.business_id = p.business_id
          left join businesses b on b.id = p.business_id
          left join business_profile_revision_translations t1 on t1.revision_id = pr.published_revision_id and t1.locale = r.content_locale
          left join business_profile_revision_translations t2 on t2.revision_id = pr.published_revision_id and t2.locale = b.default_locale
         where p.state = 'published' and p.expires_at > now()
           and ${scope}
           and (p.content_class = 'official'
                or (${includeBusiness} and pr.publication_state = 'published' and b.status = 'active' and not b.is_deleted and b.deleted_at is null))
           ${followFilter}`
        : sql`
        select null::uuid as id, null::text as handle, false as pinned, null::text as content_class, null::timestamptz as published_at, null::text as cursor_time,
               null::text as body, null::text as link_url, null::text as content_locale, null::text as business_handle, null::text as business_name,
               null::uuid as author_id, null::text as author_name, null::text as post_kind, null::int as like_count, null::boolean as viewer_liked, null::int as comment_count, null::uuid as shared_by_id, null::text as shared_by_name, null::int as share_count, null::boolean as viewer_shared, null::text as media_handle, null::text as image_handle where false`;
      const unionBranch = sql`${customerBranch} ${reshareBranch}`;
      const result = await db.execute(sql`
        select * from (${businessBranch} ${unionBranch}) feed(id, handle, pinned, content_class, published_at, cursor_time, body, link_url, content_locale, business_handle, business_name, author_id, author_name, post_kind, like_count, viewer_liked, comment_count, shared_by_id, shared_by_name, share_count, viewer_shared, media_handle, image_handle)
         where ${position ? sql`((case when pinned then 1 else 0 end) < ${position.p} or ((case when pinned then 1 else 0 end) = ${position.p} and (published_at < ${position.t}::timestamptz or (published_at = ${position.t}::timestamptz and id < ${position.i}::uuid))))` : sql`true`}
         order by (case when pinned then 1 else 0 end) desc, published_at desc, id desc
         limit ${input.limit + 1}`);
      const rows = result.rows as Array<{
        id: string; handle: string; pinned: boolean; content_class: 'official' | 'business' | 'customer'; published_at: Date | string; cursor_time: string;
        body: string; link_url: string | null; content_locale: string; business_handle: string | null; business_name: string | null;
        author_id: string | null; author_name: string | null; post_kind: string | null; like_count: number | null; viewer_liked: boolean | null; comment_count: number | null; shared_by_id: string | null; shared_by_name: string | null; share_count: number | null; viewer_shared: boolean | null; media_handle: string | null; image_handle: string | null;
      }>;
      const page = rows.slice(0, input.limit);
      const items: FeedItemDto[] = page.map((row) => ({
        handle: row.handle,
        contentClass: row.content_class === 'business' ? 'business_post' : row.content_class === 'customer' ? 'customer_post' : 'official',
        businessName: row.content_class === 'official' ? null : row.business_name,
        ...(row.content_class === 'customer' ? { authorId: row.author_id, authorName: row.author_name, postKind: row.post_kind as never, likeCount: row.like_count, viewerLiked: row.viewer_liked, commentCount: row.comment_count, shareCount: row.share_count, viewerShared: row.viewer_shared, ...(row.media_handle ? { mediaHandle: row.media_handle } : {}), ...(row.shared_by_id ? { sharedById: row.shared_by_id, sharedByName: row.shared_by_name } : {}) } : {}),
        // Only a business post carries a profile handle; an official item keeps exactly the original closed shape.
        ...(row.content_class === 'business' ? { businessHandle: row.business_handle } : {}),
        // CP2-03: present only when the approved live revision has a ready image of the same business; text-only posts keep the exact original shape.
        ...(input.includeBusinessImages === true && row.content_class === 'business' && row.image_handle ? { imageHandle: row.image_handle } : {}),
        body: row.body,
        linkUrl: row.link_url,
        contentLocale: row.content_locale,
        publishedAt: new Date(row.published_at).toISOString(),
      }));
      // MEDIA-02F: a business post's optional headline and category (label only) from its approved live revision, for the business handles on THIS page only.
      const businessHandles = page.filter((r) => r.content_class === 'business').map((r) => r.handle);
      if (businessHandles.length > 0) {
        const extra = await db.execute(sql`
          select p.handle, r.title, r.category,
                 ${publishedLogoAssetIdSql(sql`p.business_id`)} as logo_asset_id, ${verifiedBusinessSql(sql`p.business_id`)} as verified
            from network_posts p join network_post_revisions r on r.id = p.live_revision_id
           where p.content_class = 'business' and p.handle in (${sql.join(businessHandles.map((h) => sql`${h}`), sql`, `)})`);
        const byBusiness = new Map((extra.rows as { handle: string; title: string | null; category: string | null; logo_asset_id: string | null; verified: boolean }[]).map((r) => [r.handle, r]));
        for (const item of items) {
          if (item.contentClass !== 'business_post') continue;
          const row = byBusiness.get(item.handle);
          if (row?.title) item.title = row.title;
          if (row?.category) item.category = row.category as NonNullable<typeof item.category>;
          // MEDIA-FINAL-01A: the publisher identity is the business's authoritative record. The badge exists only while the platform verification is current.
          if (row?.logo_asset_id) item.businessLogoAssetId = row.logo_asset_id;
          if (row?.verified === true) item.businessVerified = true;
        }
      }
      // MEDIA-01: official extras (headline and resolved mentions) read for the official handles on THIS page only; business and customer items are untouched.
      const officialHandles = page.filter((r) => r.content_class === 'official').map((r) => r.handle);
      if (officialHandles.length > 0) {
        const extra = await db.execute(sql`
          select p.handle, r.title, r.body from network_posts p join network_post_revisions r on r.id = p.live_revision_id
           where p.content_class = 'official' and p.handle in (${sql.join(officialHandles.map((h) => sql`${h}`), sql`, `)})`);
        const byHandle = new Map((extra.rows as { handle: string; title: string | null; body: string }[]).map((r) => [r.handle, r]));
        const slugs = new Set<string>();
        for (const r of byHandle.values()) for (const m of r.body.matchAll(/(?<![\p{L}\p{N}_@./-])@([a-z0-9]+(?:-[a-z0-9]+)*)/gu)) slugs.add(m[1]!);
        const resolved = slugs.size === 0 ? [] : (await db.execute(sql`
          select b.slug, p.profile_handle as handle, coalesce(t.display_name, b.name) as name
            from businesses b join business_public_profiles p on p.business_id = b.id
            left join business_profile_revision_translations t on t.revision_id = p.published_revision_id and t.locale = b.default_locale
           where p.publication_state = 'published' and b.status = 'active' and not b.is_deleted and b.deleted_at is null and b.slug in (${sql.join([...slugs].map((x) => sql`${x}`), sql`, `)})`)).rows as { slug: string; handle: string; name: string }[];
        for (const item of items) {
          if (item.contentClass !== 'official') continue;
          const row = byHandle.get(item.handle);
          if (!row) continue;
          if (row.title) item.title = row.title;
          const named = resolved.filter((m) => new RegExp(`(?<![\\p{L}\\p{N}_@./-])@${m.slug}(?![\\p{L}\\p{N}_@-])`, 'u').test(row.body)).slice(0, 5);
          if (named.length > 0) item.mentions = named;
        }
      }
      if (input.includeOfficialMedia === true && officialHandles.length > 0) {
        const media = await db.execute(sql`
          select p.handle,a.id,a.content_type from network_posts p
          join network_post_revisions r on r.id=p.live_revision_id and r.status='approved'
          join network_official_attachments a on a.revision_id=r.id and a.detached_at is null and a.stored_at is not null
          join network_official_media m on m.id=a.input_id and m.content_digest=r.content_digest
          where p.content_class='official' and p.state='published' and p.expires_at>now()
          and p.handle in (${sql.join(officialHandles.map(h => sql`${h}`),sql`, `)})`);
        const refs = new Map((media.rows as {handle:string;id:string;content_type:'image/png'|'image/jpeg'|'image/webp'|'video/mp4'}[]).map(r=>[r.handle,r]));
        for (const item of items) {
          if (item.contentClass !== 'official') continue;
          const ref = refs.get(item.handle);
          if (ref) item.officialMedia = {id:ref.id,contentType:ref.content_type};
        }
      }
      const last = page[page.length - 1];
      const nextCursor = rows.length > input.limit && last
        ? encodeFeedCursor({ p: last.pinned ? 1 : 0, t: last.cursor_time, i: last.id })
        : null;
      return { items, nextCursor };
    },
  };
}
