import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { newNetworkHandle } from '../network/network-post';
import { REVIEW_MAX_BODY } from '../db/schema/community-reviews';

type Executor = Pick<Database, 'execute'>;
const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
const handleOf = (h: string) => { if (!HANDLE.test(h)) throw NOT_FOUND(); return h; };

const hasControlCharacter = (v: string): boolean => {
  for (const ch of v) {
    const n = ch.codePointAt(0) ?? 0;
    if (n <= 0x08 || n === 0x0b || n === 0x0c || (n >= 0x0e && n <= 0x1f) || n === 0x7f) return true;
  }
  return false;
};
const text = z.string().trim().min(1).max(REVIEW_MAX_BODY).refine((v) => !/[<>]/.test(v) && !hasControlCharacter(v), 'plain text only');
const rating = z.number().int().min(1).max(5);
export const createReviewSchema = z
  .object({ purchaseId: z.string().uuid(), rating, body: text.optional(), recommends: z.boolean().optional() })
  .strict();
export const editReviewSchema = z
  .object({ rating: rating.optional(), body: text.nullable().optional(), recommends: z.boolean().nullable().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'nothing to change');

const encodeCursor = (t: string, id: string) => Buffer.from(JSON.stringify([t, id])).toString('base64url');
function decodeCursor(cursor?: string | null): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v[0]) && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/.test(v[1])) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
}

export type ReviewDto = {
  response: { handle: string; body: string; edited: boolean; createdAt: string } | null;
  handle: string; rating: number; body: string | null; recommends: boolean | null; verified: boolean; branchName: string | null;
  businessName: string; businessHandle: string; reviewerId: string | null; reviewerName: string | null; edited: boolean; createdAt: string; mine: boolean;
};

/**
 * Columns a review read may ever return. Deliberately explicit: no purchase amount, receipt or external reference, no loyalty balance and no
 * internal ids except the reviewer's opaque id when that member is discoverable.
 */
const REVIEW_SELECT = (viewerId: string) => sql`
  r.handle, r.rating, r.body, r.recommends, r.edited_at, r.created_at, r.reviewer_customer_id,
  to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ct, r.id,
  (pe.payment_status = 'confirmed') as verified,
  br.name as branch_name, b.name as business_name, bp.profile_handle as business_handle,
  case when pf.discoverable then pf.display_name end as reviewer_name,
  (pf.discoverable or r.reviewer_customer_id = ${viewerId}::uuid) as show_reviewer,
  rr.handle as resp_handle, rr.body as resp_body, rr.edited_at as resp_edited_at, rr.created_at as resp_created_at`;
const REVIEW_FROM = sql`
  from community_business_reviews r
  join loyalty_purchase_events pe on pe.id = r.purchase_event_id
  join businesses b on b.id = r.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
  join business_public_profiles bp on bp.business_id = r.business_id and bp.publication_state = 'published'
  left join branches br on br.id = r.branch_id
  left join community_customer_profiles pf on pf.customer_id = r.reviewer_customer_id
  left join community_review_responses rr on rr.review_id = r.id and rr.state = 'published'`;
const REVIEW_VISIBLE = (viewerId: string) => sql`
  r.state = 'published'
  and exists (select 1 from customers rc where rc.id = r.reviewer_customer_id
               and (rc.anonymized_at is null and (rc.status = 'active' or (rc.status = 'suspended' and rc.suspended_until is not null and rc.suspended_until <= now()))))
  and not exists (select 1 from community_customer_blocks rb
                   where (rb.blocker_id = ${viewerId}::uuid and rb.blocked_id = r.reviewer_customer_id)
                      or (rb.blocker_id = r.reviewer_customer_id and rb.blocked_id = ${viewerId}::uuid))`;

/**
 * COM-LIVE-10 verified-purchase reviews. Eligibility comes ONLY from an authoritative, confirmed loyalty purchase event owned by the reviewer;
 * the database trigger re-checks it, so a QR scan or membership alone can never produce a review. One review per purchase. Read paths return
 * a closed projection that never contains transaction values, receipts or balances.
 */
export class CommunityReviewsService {
  constructor(private readonly db: Executor) {}

  private toDto(row: Record<string, unknown>, viewerId: string): ReviewDto {
    const show = Boolean(row.show_reviewer);
    return {
      handle: row.handle as string,
      rating: Number(row.rating),
      body: (row.body as string | null) ?? null,
      recommends: (row.recommends as boolean | null) ?? null,
      verified: Boolean(row.verified),
      branchName: (row.branch_name as string | null) ?? null,
      businessName: row.business_name as string,
      businessHandle: row.business_handle as string,
      reviewerId: show ? (row.reviewer_customer_id as string) : null,
      reviewerName: show ? ((row.reviewer_name as string | null) ?? null) : null,
      edited: row.edited_at !== null && row.edited_at !== undefined,
      createdAt: new Date(row.created_at as string).toISOString(),
      mine: row.reviewer_customer_id === viewerId,
      response: row.resp_handle ? { handle: row.resp_handle as string, body: row.resp_body as string, edited: row.resp_edited_at != null, createdAt: new Date(row.resp_created_at as string).toISOString() } : null,
    };
  }

  /** The session customer's own confirmed purchases that have not been reviewed yet, at published, active businesses. No amounts. */
  async eligiblePurchases(customerId: string) {
    const r = await this.db.execute(sql`
      select pe.id as purchase_id, b.name as business_name, bp.profile_handle as business_handle, br.name as branch_name, pe.occurred_at
        from loyalty_purchase_events pe
        join businesses b on b.id = pe.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
        join business_public_profiles bp on bp.business_id = pe.business_id and bp.publication_state = 'published'
        left join branches br on br.id = pe.branch_id
       where pe.customer_id = ${customerId}::uuid and pe.payment_status = 'confirmed'
         and not exists (select 1 from community_business_reviews x where x.purchase_event_id = pe.id)
       order by pe.occurred_at desc limit 50`);
    return (r.rows as Array<Record<string, unknown>>).map((x) => ({
      purchaseId: x.purchase_id as string,
      businessName: x.business_name as string,
      businessHandle: x.business_handle as string,
      branchName: (x.branch_name as string | null) ?? null,
      occurredAt: new Date(x.occurred_at as string).toISOString(),
    }));
  }

  async create(customerId: string, input: z.infer<typeof createReviewSchema>): Promise<{ handle: string }> {
    const p = createReviewSchema.parse(input);
    const ev = await this.db.execute(sql`
      select pe.business_id, pe.payment_status from loyalty_purchase_events pe
        join customers c on c.id = pe.customer_id and c.anonymized_at is null and c.status = 'active'
        join businesses b on b.id = pe.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
        join business_public_profiles bp on bp.business_id = pe.business_id and bp.publication_state = 'published'
       where pe.id = ${p.purchaseId}::uuid and pe.customer_id = ${customerId}::uuid`);
    const row = ev.rows[0] as { business_id: string; payment_status: string } | undefined;
    // Not yours, unknown, or not a published business: indistinguishable, so purchase ids cannot be probed.
    if (!row) throw new AppError('This purchase cannot be reviewed.', 403, 'COMMUNITY_REVIEW_NOT_ELIGIBLE');
    if (row.payment_status !== 'confirmed') throw new AppError('This purchase cannot be reviewed.', 403, 'COMMUNITY_REVIEW_NOT_ELIGIBLE');
    const handle = newNetworkHandle();
    try {
      await this.db.execute(sql`
        insert into community_business_reviews (handle, reviewer_customer_id, business_id, purchase_event_id, rating, body, recommends)
        values (${handle}, ${customerId}::uuid, ${row.business_id}::uuid, ${p.purchaseId}::uuid, ${p.rating}, ${p.body ?? null}, ${p.recommends ?? null})`);
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === '23505') throw new AppError('This purchase already has a review.', 409, 'COMMUNITY_REVIEW_DUPLICATE');
      if (code === '23514') throw new AppError('This purchase cannot be reviewed.', 403, 'COMMUNITY_REVIEW_NOT_ELIGIBLE');
      throw e;
    }
    return { handle };
  }

  /** Published reviews of a business (newest first) plus the authoritative summary. Generic 404 for an unpublished or inactive business. */
  async listForBusiness(viewerId: string, businessHandle: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const h = handleOf(businessHandle);
    const biz = await this.db.execute(sql`
      select b.id from business_public_profiles bp join businesses b on b.id = bp.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
       where bp.profile_handle = ${h} and bp.publication_state = 'published'`);
    const b = biz.rows[0] as { id: string } | undefined;
    if (!b) throw NOT_FOUND();
    const summary = await this.db.execute(sql`
      select count(*)::int as n, round(avg(rating)::numeric, 1)::float as avg from community_business_reviews where business_id = ${b.id}::uuid and state = 'published'`);
    const s = summary.rows[0] as { n: number; avg: number | null };
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select ${REVIEW_SELECT(viewerId)} ${REVIEW_FROM}
       where r.business_id = ${b.id}::uuid and ${REVIEW_VISIBLE(viewerId)}
         ${cur ? sql`and (r.created_at, r.id) < (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by r.created_at desc, r.id desc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return {
      summary: { count: Number(s.n), average: s.avg === null ? null : Number(s.avg) },
      items: slice.map((x) => this.toDto(x, viewerId)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.ct as string, last.id as string) : null,
    };
  }

  /** A customer's published reviews, shown on their Community profile only when that profile is visible to the viewer. */
  async listForCustomer(viewerId: string, customerId: string, opts: { limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    if (!z.string().uuid().safeParse(customerId).success) throw NOT_FOUND();
    if (customerId !== viewerId) {
      const vis = await this.db.execute(sql`
        select 1 from community_customer_profiles p join customers c on c.id = p.customer_id
         where p.customer_id = ${customerId}::uuid and p.discoverable
           and (c.anonymized_at is null and (c.status = 'active' or (c.status = 'suspended' and c.suspended_until is not null and c.suspended_until <= now())))
           and not exists (select 1 from community_customer_blocks bl where (bl.blocker_id = ${viewerId}::uuid and bl.blocked_id = p.customer_id) or (bl.blocker_id = p.customer_id and bl.blocked_id = ${viewerId}::uuid))`);
      if (vis.rows.length === 0) throw NOT_FOUND();
    }
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select ${REVIEW_SELECT(viewerId)} ${REVIEW_FROM}
       where r.reviewer_customer_id = ${customerId}::uuid and ${REVIEW_VISIBLE(viewerId)}
         ${cur ? sql`and (r.created_at, r.id) < (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by r.created_at desc, r.id desc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return { items: slice.map((x) => this.toDto(x, viewerId)), nextCursor: rows.length > limit && last ? encodeCursor(last.ct as string, last.id as string) : null };
  }

  /** The reviewer edits only their own published review; the edit is marked and the purchase link cannot change. */
  async edit(customerId: string, handle: string, input: z.infer<typeof editReviewSchema>): Promise<{ edited: true }> {
    const p = editReviewSchema.parse(input);
    const sets = [sql`edited_at = now()`];
    if (p.rating !== undefined) sets.push(sql`rating = ${p.rating}`);
    if (p.body !== undefined) sets.push(sql`body = ${p.body}`);
    if (p.recommends !== undefined) sets.push(sql`recommends = ${p.recommends}`);
    const res = await this.db.execute(sql`
      update community_business_reviews set ${sql.join(sets, sql`, `)}
       where handle = ${handleOf(handle)} and reviewer_customer_id = ${customerId}::uuid and state = 'published' returning id`);
    if (res.rows.length === 0) throw NOT_FOUND();
    return { edited: true };
  }

  async withdraw(customerId: string, handle: string): Promise<{ withdrawn: true }> {
    const r = await this.db.execute(sql`
      update community_business_reviews set state = 'withdrawn', state_changed_at = now()
       where handle = ${handleOf(handle)} and reviewer_customer_id = ${customerId}::uuid and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { withdrawn: true };
  }

  /** Platform takedown after a report. Businesses have no path to this method. */
  async remove(handle: string): Promise<{ removed: true }> {
    const r = await this.db.execute(sql`
      update community_business_reviews set state = 'removed', state_changed_at = now() where handle = ${handleOf(handle)} and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { removed: true };
  }
}
