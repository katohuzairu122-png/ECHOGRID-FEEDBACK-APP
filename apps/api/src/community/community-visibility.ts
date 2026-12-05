import { sql, type SQL } from 'drizzle-orm';

/**
 * The ONE authoritative visibility predicate for customer posts (COM-LIVE-04/21). Used by the Community Feed and by every interaction
 * (likes, later comments and reshares) so a post that cannot be seen can never be interacted with. A post is visible to a viewer only when:
 * it is published with an approved live revision; its author is active (a suspension that has ended counts as active), has a discoverable
 * Community profile; and no block exists in either direction between viewer and author. The author's own post is always visible to them
 * once published (a block with oneself is impossible).
 */
export function customerPostVisibleTo(viewerId: string, alias = 'cp'): SQL {
  const a = sql.raw(alias);
  return sql`(
    ${a}.state = 'published'
    and exists (select 1 from community_customer_post_revisions vr where vr.id = ${a}.live_revision_id and vr.status = 'approved')
    and exists (select 1 from community_customer_profiles vp where vp.customer_id = ${a}.author_customer_id and vp.discoverable)
    and exists (select 1 from customers vc where vc.id = ${a}.author_customer_id
                 and (vc.anonymized_at is null and (vc.status = 'active' or (vc.status = 'suspended' and vc.suspended_until is not null and vc.suspended_until <= now()))))
    and not exists (select 1 from community_customer_blocks vb
                     where (vb.blocker_id = ${viewerId}::uuid and vb.blocked_id = ${a}.author_customer_id)
                        or (vb.blocker_id = ${a}.author_customer_id and vb.blocked_id = ${viewerId}::uuid))
  )`;
}

/**
 * A comment (or reply) is visible to a viewer only when it is published, its author is active and has a Community profile, no block exists
 * between viewer and author in either direction, and (for a reply) its parent comment is itself published. The parent POST's visibility is
 * checked separately with customerPostVisibleTo, so a comment on an invisible post is never reachable.
 */
export function commentVisibleTo(viewerId: string, alias = 'cm'): SQL {
  const a = sql.raw(alias);
  return sql`(
    ${a}.state = 'published'
    and exists (select 1 from community_customer_profiles cpf where cpf.customer_id = ${a}.author_customer_id)
    and exists (select 1 from customers cc where cc.id = ${a}.author_customer_id
                 and (cc.anonymized_at is null and (cc.status = 'active' or (cc.status = 'suspended' and cc.suspended_until is not null and cc.suspended_until <= now()))))
    and not exists (select 1 from community_customer_blocks cb
                     where (cb.blocker_id = ${viewerId}::uuid and cb.blocked_id = ${a}.author_customer_id)
                        or (cb.blocker_id = ${a}.author_customer_id and cb.blocked_id = ${viewerId}::uuid))
    and (${a}.parent_comment_id is null or exists (select 1 from community_customer_post_comments pc where pc.id = ${a}.parent_comment_id and pc.state = 'published'))
  )`;
}

/**
 * A reshare is visible to a viewer only when the ORIGINAL post is visible to them (customerPostVisibleTo, checked by the caller) AND the
 * sharer is a visible Community member: active, discoverable, and not blocked either way with the viewer. A viewer may always see their
 * own reshares.
 */
export function resharerVisibleTo(viewerId: string, alias = 'rs'): SQL {
  const a = sql.raw(alias);
  return sql`(
    ${a}.sharer_customer_id = ${viewerId}::uuid
    or (
      exists (select 1 from community_customer_profiles rpf where rpf.customer_id = ${a}.sharer_customer_id and rpf.discoverable)
      and exists (select 1 from customers rc where rc.id = ${a}.sharer_customer_id
                   and (rc.anonymized_at is null and (rc.status = 'active' or (rc.status = 'suspended' and rc.suspended_until is not null and rc.suspended_until <= now()))))
      and not exists (select 1 from community_customer_blocks rb
                       where (rb.blocker_id = ${viewerId}::uuid and rb.blocked_id = ${a}.sharer_customer_id)
                          or (rb.blocker_id = ${a}.sharer_customer_id and rb.blocked_id = ${viewerId}::uuid))
    )
  )`;
}
