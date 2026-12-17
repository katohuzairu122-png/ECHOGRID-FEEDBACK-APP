import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { Bindings } from '../config/env';
import { createDb, type Db } from '../db/client';
import { AppError } from '../lib/errors';
import type { CustomerAuthVariables } from '../middleware/customer-authenticate';

/**
 * D5 (Owner decision): a member who has not accepted a MATERIAL terms version has NEW activity paused. Membership, points, reading, leaving,
 * editing/deleting their own content, blocking and reporting stay available. Nothing is paused unless a publication is explicitly marked
 * `materialChange: true` (set only in the immutable publication record), so an unmarked or non-material version never pauses anyone.
 */
export const COMMUNITY_TERMS_ACCEPTANCE_REQUIRED = 'COMMUNITY_TERMS_ACCEPTANCE_REQUIRED';

/** New activity = creating or changing public content or social links. Safety (reports, blocks), profile and deletes are never paused. */
export function isNewCommunityActivity(method: string, path: string): boolean {
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH') return false;
  return !/\/reports$/.test(path) && !/\/blocks(\/|$)/.test(path) && !/\/profile$/.test(path);
}

/** True for an ACTIVE member whose latest accepted publication is older than the newest effective, approved material publication.
 * An active member with no readable acceptance is paused (fail closed) once any material publication exists. Everyone else is never paused here. */
export async function communityActivityPaused(db: Db, customerId: string): Promise<boolean> {
  const { rows } = await db.execute<{ paused: boolean }>(sql`
    select (
      exists (select 1 from community_memberships m where m.customer_id = ${customerId} and m.status = 'active')
      and exists (
        select 1 from community_terms_publications p
        where p.publication->>'materialChange' = 'true'
          and p.publication->'approval'->>'status' = 'approved'
          and (p.publication->>'effectiveAt')::timestamptz <= now()
          and (p.publication->>'publishedAt')::timestamptz > coalesce((
            select (a.publication->>'publishedAt')::timestamptz
            from consent_grants g join community_terms_publications a on a.id::text = g.metadata->>'publicationId'
            where g.customer_id = ${customerId} and g.purpose = 'community_membership' and g.status = 'active'
            order by g.granted_at desc limit 1), '-infinity'::timestamptz))
    ) as paused`);
  return rows[0]?.paused === true;
}

export async function assertCommunityTermsCurrent(db: Db, customerId: string): Promise<void> {
  if (await communityActivityPaused(db, customerId)) {
    throw new AppError('Please review and accept the updated Community terms to continue.', 403, COMMUNITY_TERMS_ACCEPTANCE_REQUIRED);
  }
}

/** Production wiring for the routers' optional `assertTermsCurrent` option. Test doubles omit it. */
export async function assertCommunityTermsCurrentForRequest(c: Context<{ Bindings: Bindings; Variables: CustomerAuthVariables }>, customerId: string): Promise<void> {
  if (!isNewCommunityActivity(c.req.method, c.req.path)) return;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { await assertCommunityTermsCurrent(db, customerId); } finally { c.executionCtx.waitUntil(close()); }
}
