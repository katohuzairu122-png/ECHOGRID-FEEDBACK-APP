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
                 and (vc.status = 'active' or (vc.status = 'suspended' and vc.suspended_until is not null and vc.suspended_until <= now())))
    and not exists (select 1 from community_customer_blocks vb
                     where (vb.blocker_id = ${viewerId}::uuid and vb.blocked_id = ${a}.author_customer_id)
                        or (vb.blocker_id = ${a}.author_customer_id and vb.blocked_id = ${viewerId}::uuid))
  )`;
}
