import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { newNetworkHandle } from '../network/network-post';
import { RESPONSE_MAX_BODY } from '../db/schema/community-review-responses';
import { emitCommunityNotification } from './community-notifications.service';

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
const text = z.string().trim().min(1).max(RESPONSE_MAX_BODY).refine((v) => !/[<>]/.test(v) && !hasControlCharacter(v), 'plain text only');
export const respondSchema = z.object({ body: text }).strict();
export const editResponseSchema = respondSchema;

const encodeCursor = (t: string, id: string) => Buffer.from(JSON.stringify([t, id])).toString('base64url');
function decodeCursor(cursor?: string | null): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v[0]) && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/.test(v[1])) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new AppError('Invalid cursor.', 400, 'VALIDATION_ERROR');
}

/**
 * COM-LIVE-11 business responses to reviews. Every method is scoped to the caller's own business id (resolved from the authenticated tenant, never from the
 * request body). A response is a separate row: this class has NO method that edits, hides, reorders or deletes a review, so a business cannot suppress a
 * negative review; only platform moderation can, after a report. One response per review (unique), publishable only on a published review of the same business.
 */
export class CommunityReviewResponsesService {
  constructor(private readonly db: Executor) {}

  /** The business's published reviews, newest first, each with its response if any. Reviewer identity only when discoverable; no purchase data. */
  async list(businessId: string, opts: { unanswered?: boolean | undefined; limit?: number | undefined; cursor?: string | null | undefined } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const cur = decodeCursor(opts.cursor);
    const r = await this.db.execute(sql`
      select r.handle, r.rating, r.body, r.recommends, r.created_at, r.id,
             to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ct,
             case when pf.discoverable then pf.display_name end as reviewer_name,
             rr.handle as resp_handle, rr.body as resp_body, rr.edited_at as resp_edited_at, rr.created_at as resp_created_at
        from community_business_reviews r
        join customers rc on rc.id = r.reviewer_customer_id and (rc.anonymized_at is null and (rc.status = 'active' or (rc.status = 'suspended' and rc.suspended_until is not null and rc.suspended_until <= now())))
        left join community_customer_profiles pf on pf.customer_id = r.reviewer_customer_id
        left join community_review_responses rr on rr.review_id = r.id and rr.state = 'published'
       where r.business_id = ${businessId}::uuid and r.state = 'published'
         ${opts.unanswered ? sql`and rr.id is null` : sql``}
         ${cur ? sql`and (r.created_at, r.id) < (${cur[0]}::timestamptz, ${cur[1]}::uuid)` : sql``}
       order by r.created_at desc, r.id desc limit ${limit + 1}`);
    const rows = r.rows as Array<Record<string, unknown>>;
    const slice = rows.slice(0, limit);
    const last = slice.at(-1);
    return {
      items: slice.map((x) => ({
        handle: x.handle as string, rating: Number(x.rating), body: (x.body as string | null) ?? null, recommends: (x.recommends as boolean | null) ?? null,
        reviewerName: (x.reviewer_name as string | null) ?? null, createdAt: new Date(x.created_at as string).toISOString(),
        response: x.resp_handle ? { handle: x.resp_handle as string, body: x.resp_body as string, edited: x.resp_edited_at != null, createdAt: new Date(x.resp_created_at as string).toISOString() } : null,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.ct as string, last.id as string) : null,
    };
  }

  async respond(businessId: string, userId: string, reviewHandle: string, input: z.infer<typeof respondSchema>): Promise<{ handle: string }> {
    const p = respondSchema.parse(input);
    const rv = await this.db.execute(sql`select id, reviewer_customer_id from community_business_reviews where handle = ${handleOf(reviewHandle)} and business_id = ${businessId}::uuid and state = 'published'`);
    const review = rv.rows[0] as { id: string; reviewer_customer_id: string } | undefined;
    if (!review) throw NOT_FOUND();
    const handle = newNetworkHandle();
    try {
      await this.db.execute(sql`
        insert into community_review_responses (handle, review_id, business_id, responder_user_id, body)
        values (${handle}, ${review.id}::uuid, ${businessId}::uuid, ${userId}::uuid, ${p.body})`);
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === '23505') throw new AppError('This review already has a response.', 409, 'COMMUNITY_RESPONSE_DUPLICATE');
      throw e;
    }
    await emitCommunityNotification(this.db, { recipientId: review.reviewer_customer_id, kind: 'review_response', subjectKind: 'review', subjectHandle: handleOf(reviewHandle), dedupeKey: `response:${handle}` });
    return { handle };
  }

  async edit(businessId: string, handle: string, input: z.infer<typeof editResponseSchema>): Promise<{ edited: true }> {
    const p = editResponseSchema.parse(input);
    const r = await this.db.execute(sql`
      update community_review_responses set body = ${p.body}, edited_at = now()
       where handle = ${handleOf(handle)} and business_id = ${businessId}::uuid and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { edited: true };
  }

  async withdraw(businessId: string, handle: string): Promise<{ withdrawn: true }> {
    const r = await this.db.execute(sql`
      update community_review_responses set state = 'withdrawn', state_changed_at = now()
       where handle = ${handleOf(handle)} and business_id = ${businessId}::uuid and state = 'published' returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { withdrawn: true };
  }
}
