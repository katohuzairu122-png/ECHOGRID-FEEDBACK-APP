import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { newNetworkHandle, isNetworkReasonCode } from '../network/network-post';
import { CUSTOMER_POST_KINDS, CUSTOMER_POST_MAX_BODY } from '../db/schema/community-customer-posts';
import { NETWORK_LOCALES, type NetworkReasonCode } from '../db/schema/network-posts';
import { emitCommunityNotification } from './community-notifications.service';
import { evaluateOfficialScreening, type OfficialScreeningResult } from '@echo-grid-feedback/shared-types';
import { CommunityScreeningService } from '../network/community-screening.service';

type Executor = Pick<Database, 'execute'>;
const NOT_FOUND = () => new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
/** Proposed abuse-prevention safety limit (not an Owner-approved allowance): a customer cannot queue unbounded unreviewed posts. */
export const MAX_PENDING_POSTS_PER_CUSTOMER = 5;
/** PCC-OD-03 E-5: an author may edit their own post for 24 hours. The window is anchored on the ORIGINAL publication time (creation time while never published) and no edit moves it. */
export const CUSTOMER_POST_EDIT_WINDOW_HOURS = 24;

/** True when the text holds a C0 control character other than tab, line feed or carriage return (or DEL). Checked by code point, not by a regex. */
const hasControlCharacter = (v: string): boolean => {
  for (const ch of v) {
    const n = ch.codePointAt(0) ?? 0;
    if (n <= 0x08 || n === 0x0b || n === 0x0c || (n >= 0x0e && n <= 0x1f) || n === 0x7f) return true;
  }
  return false;
};
const body = z.string().trim().min(1).max(CUSTOMER_POST_MAX_BODY).refine((v) => !/[<>]/.test(v) && !hasControlCharacter(v), 'plain text only');
export const createPostSchema = z
  .object({
    kind: z.enum(CUSTOMER_POST_KINDS),
    body,
    contentLocale: z.enum(NETWORK_LOCALES),
    businessId: z.string().uuid().nullable().optional(),
  })
  .strict();
export const editPostSchema = z.object({ body, contentLocale: z.enum(NETWORK_LOCALES).optional() }).strict();
export type CreatePostInput = z.infer<typeof createPostSchema>;

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const handleOf = (h: string) => { if (!HANDLE.test(h)) throw NOT_FOUND(); return h; };

/**
 * COM-LIVE-02/03/04: customer-authored posts (AMD-COM-01..03). Pre-moderated: a revision is pending until a platform moderator
 * approves it, and only the approved live revision is ever returned to other customers. Ownership always comes from the session.
 */
export type CustomerPostOutcome = { handle: string; state: 'pending' | 'published'; outcome?: 'PASS' | 'REVIEW_REQUIRED' };

export class CommunityCustomerPostsService {
  /** `direct` is MEDIA-02E and comes only from the server-side control, never from the client. */
  constructor(private readonly db: Executor, private readonly options: { direct?: boolean } = {}) {}

  /**
   * MEDIA-02E. The MEDIA-01 screening contract applied to a customer text. CORRECTION_REQUIRED and BLOCKED store nothing and say why; SCREENING_UNAVAILABLE fails safely
   * (503, nothing stored); REVIEW_REQUIRED keeps the existing moderator queue; PASS may publish. A customer text may not mention businesses (the business association is
   * the explicit `businessId` field), so any @mention is a correction.
   */
  async screen(body: string, locale: string, excludePostId: string | null = null): Promise<OfficialScreeningResult> {
    let policy;
    try { policy = await new CommunityScreeningService(this.db as never).activePolicy(); } catch { throw new AppError('Screening is temporarily unavailable.', 503, 'SCREENING_UNAVAILABLE'); }
    let recent: string[] | undefined;
    try {
      const rows = (await this.db.execute(sql`
        select r.body from community_customer_post_revisions r
         where r.created_at > now() - interval '14 days' and r.status <> 'superseded' ${excludePostId ? sql`and r.post_id <> ${excludePostId}::uuid` : sql``}
         order by r.created_at desc limit 200`)).rows as { body: string }[];
      recent = rows.map((r) => r.body);
    } catch { recent = undefined; }
    const result = evaluateOfficialScreening({ body, contentLocale: locale }, { resolvedMentions: [], ...(recent ? { recentBodies: recent } : {}) }, policy);
    const findings = result.mentions.length > 0 ? [...result.findings.filter((f) => f.code !== 'mention_unknown'), { code: 'mention_not_allowed', severity: 'correction' as const, field: 'body' as const }] : result.findings;
    const has = (s: string) => findings.some((f) => f.severity === s);
    const outcome = has('unavailable') ? 'SCREENING_UNAVAILABLE' : has('block') ? 'BLOCKED' : has('correction') ? 'CORRECTION_REQUIRED' : has('review') ? 'REVIEW_REQUIRED' : 'PASS';
    return { ...result, findings, outcome };
  }

  private refuse(result: OfficialScreeningResult): never {
    if (result.outcome === 'SCREENING_UNAVAILABLE') throw new AppError('Screening could not be completed. Nothing was posted; try again.', 503, 'SCREENING_UNAVAILABLE');
    throw new AppError(result.outcome === 'BLOCKED' ? 'This post cannot be published under the Community rules.' : 'Please correct your post before it can be published.', 422, 'COMMUNITY_POST_SCREENING',
      { outcome: result.outcome, findings: result.findings.map((f) => ({ code: f.code, field: f.field })) });
  }

  /** Publishes a freshly written pending revision directly: evidence first (database-checked), then approval, then the post goes live. Any failure leaves it pending for a moderator. */
  private async publishPending(revisionId: string, postId: string, authorId: string, screening: OfficialScreeningResult): Promise<boolean> {
    try {
      const ev = await this.db.execute(sql`
        insert into community_customer_publications (revision_id, post_id, author_customer_id, content_digest, screening_outcome, policy_version, findings)
        select r.id, r.post_id, ${authorId}::uuid, encode(sha256(convert_to(r.body || chr(1) || r.content_locale, 'UTF8')), 'hex'), 'PASS', ${screening.policyVersion},
               ${JSON.stringify(screening.findings.map((f) => f.code))}::jsonb
          from community_customer_post_revisions r where r.id = ${revisionId}::uuid and r.status = 'pending' returning id`);
      const evidenceId = (ev.rows[0] as { id: string } | undefined)?.id;
      if (!evidenceId) return false;
      await this.db.execute(sql`update community_customer_post_revisions set status = 'superseded' where post_id = ${postId}::uuid and status = 'approved'`);
      await this.db.execute(sql`update community_customer_post_revisions set status = 'approved', decided_at = now(), decision_basis = 'direct', publication_id = ${evidenceId}::uuid where id = ${revisionId}::uuid`);
      await this.db.execute(sql`update community_customer_posts set state = 'published', live_revision_id = ${revisionId}::uuid, published_at = coalesce(published_at, now()), state_changed_at = now() where id = ${postId}::uuid`);
      return true;
    } catch {
      return false;
    }
  }

  async create(customerId: string, input: CreatePostInput): Promise<CustomerPostOutcome> {
    const p = createPostSchema.parse(input);
    // Posting is public presence: it needs an explicit, discoverable Community profile (opt-in), and an active account.
    const prof = await this.db.execute(sql`
      select 1 from community_customer_profiles pf join customers c on c.id = pf.customer_id
       where pf.customer_id = ${customerId}::uuid and pf.discoverable and c.anonymized_at is null and c.status = 'active'`);
    if (prof.rows.length === 0) throw new AppError('Create a discoverable Community profile first.', 403, 'COMMUNITY_PROFILE_REQUIRED');
    const pending = await this.db.execute(sql`
      select count(*)::int n from community_customer_posts where author_customer_id = ${customerId}::uuid and state = 'pending'`);
    if (Number((pending.rows[0] as { n: number }).n) >= MAX_PENDING_POSTS_PER_CUSTOMER) {
      throw new AppError('Too many posts awaiting review.', 429, 'COMMUNITY_POST_PENDING_LIMIT');
    }
    if (p.businessId) {
      // A business may be associated only if the customer holds an active loyalty account there and the business has a published profile.
      const ok = await this.db.execute(sql`
        select 1 from loyalty_accounts la
          join business_public_profiles pr on pr.business_id = la.business_id and pr.publication_state = 'published'
          join businesses b on b.id = la.business_id and b.status = 'active' and not b.is_deleted and b.deleted_at is null
         where la.customer_id = ${customerId}::uuid and la.business_id = ${p.businessId}::uuid and la.status = 'active' and la.deleted_at is null`);
      if (ok.rows.length === 0) throw new AppError('You can only mention a business you take part in.', 403, 'COMMUNITY_BUSINESS_NOT_ELIGIBLE');
    }
    const screening = this.options.direct ? await this.screen(p.body, p.contentLocale) : null;
    if (screening && screening.outcome !== 'PASS' && screening.outcome !== 'REVIEW_REQUIRED') this.refuse(screening);
    const handle = newNetworkHandle();
    const created = await this.db.execute(sql`
      with post as (
        insert into community_customer_posts (handle, author_customer_id, kind, business_id)
        values (${handle}, ${customerId}::uuid, ${p.kind}, ${p.businessId ?? null}::uuid) returning id),
      rev as (
        insert into community_customer_post_revisions (post_id, revision_no, body, content_locale)
        select id, 1, ${p.body}, ${p.contentLocale} from post returning id, post_id)
      select id, post_id from rev`);
    const row = created.rows[0] as { id: string; post_id: string } | undefined;
    if (screening?.outcome === 'PASS' && row && (await this.publishPending(row.id, row.post_id, customerId, screening))) return { handle, state: 'published', outcome: 'PASS' };
    return { handle, state: 'pending', ...(screening ? { outcome: 'REVIEW_REQUIRED' as const } : {}) };
  }

  /** An edit never changes what is live: it creates a new pending revision (replacing any earlier unreviewed one). */
  async edit(customerId: string, handle: string, input: z.infer<typeof editPostSchema>): Promise<{ handle: string; state: 'pending_revision' | 'published'; outcome?: 'PASS' | 'REVIEW_REQUIRED' }> {
    const p = editPostSchema.parse(input);
    const h = handleOf(handle);
    const post = await this.db.execute(sql`
      select id, state, (now() > coalesce(published_at, created_at) + make_interval(hours => ${CUSTOMER_POST_EDIT_WINDOW_HOURS})) as window_closed
        from community_customer_posts where handle = ${h} and author_customer_id = ${customerId}::uuid for update`);
    const row = post.rows[0] as { id: string; state: string; window_closed: boolean } | undefined;
    if (!row || !['pending', 'published'].includes(row.state)) throw NOT_FOUND();
    if (row.window_closed) throw new AppError(`A post can be edited for ${CUSTOMER_POST_EDIT_WINDOW_HOURS} hours after it was first published.`, 409, 'EDIT_WINDOW_CLOSED');
    let screening: OfficialScreeningResult | null = null;
    if (this.options.direct) {
      const loc = p.contentLocale ?? String(((await this.db.execute(sql`select content_locale from community_customer_post_revisions where post_id = ${row.id}::uuid order by revision_no desc limit 1`)).rows[0] as { content_locale: string }).content_locale);
      screening = await this.screen(p.body, loc, row.id);
      if (screening.outcome !== 'PASS' && screening.outcome !== 'REVIEW_REQUIRED') this.refuse(screening);
    }
    await this.db.execute(sql`
      update community_customer_post_revisions set status = 'superseded' where post_id = ${row.id}::uuid and status = 'pending'`);
    const added = await this.db.execute(sql`
      insert into community_customer_post_revisions (post_id, revision_no, body, content_locale)
      select ${row.id}::uuid, coalesce(max(revision_no), 0) + 1, ${p.body},
             coalesce(${p.contentLocale ?? null}, (select content_locale from community_customer_post_revisions where post_id = ${row.id}::uuid order by revision_no desc limit 1))
        from community_customer_post_revisions where post_id = ${row.id}::uuid returning id`);
    const revId = (added.rows[0] as { id: string } | undefined)?.id;
    if (screening?.outcome === 'PASS' && revId && (await this.publishPending(revId, row.id, customerId, screening))) return { handle: h, state: 'published', outcome: 'PASS' };
    return { handle: h, state: 'pending_revision', ...(screening ? { outcome: 'REVIEW_REQUIRED' as const } : {}) };
  }

  /** Author deletes their own post: it disappears everywhere at once; revisions stay for moderation evidence until account deletion. */
  async withdraw(customerId: string, handle: string): Promise<{ withdrawn: true }> {
    const r = await this.db.execute(sql`
      update community_customer_posts set state = 'withdrawn', state_changed_at = now()
       where handle = ${handleOf(handle)} and author_customer_id = ${customerId}::uuid and state in ('pending','published') returning id`);
    if (r.rows.length === 0) throw NOT_FOUND();
    return { withdrawn: true };
  }

  async listOwn(customerId: string) {
    const r = await this.db.execute(sql`
      select p.handle, p.kind, p.state, p.business_id, p.created_at,
             (coalesce(p.published_at, p.created_at) + make_interval(hours => ${CUSTOMER_POST_EDIT_WINDOW_HOURS})) as editable_until,
             (select r.body from community_customer_post_revisions r where r.id = p.live_revision_id) as live_body,
             (select r.body from community_customer_post_revisions r where r.post_id = p.id order by r.revision_no desc limit 1) as latest_body,
             (select r.status from community_customer_post_revisions r where r.post_id = p.id order by r.revision_no desc limit 1) as latest_status,
             (select r.reason_code from community_customer_post_revisions r where r.post_id = p.id order by r.revision_no desc limit 1) as latest_reason
        from community_customer_posts p where p.author_customer_id = ${customerId}::uuid and p.state <> 'withdrawn'
       order by p.created_at desc limit 50`);
    return r.rows;
  }

  /** Platform moderation queue: pending revisions, oldest first. Never returns contact data; the author is an opaque customer id. */
  /** Pending revisions, oldest first. Paginated (limit up to 100, offset) and optionally filtered by content locale. A bare number is the legacy limit. */
  async queue(options: number | { limit?: number; offset?: number; locale?: string } = 25) {
    const o = typeof options === 'number' ? { limit: options } : options;
    const limit = Math.min(Math.max(o.limit ?? 25, 1), 100);
    const offset = Math.min(Math.max(o.offset ?? 0, 0), 100_000);
    const r = await this.db.execute(sql`
      select r.id as revision_id, p.handle, p.kind, p.author_customer_id, r.revision_no, r.body, r.content_locale, r.created_at
        from community_customer_post_revisions r join community_customer_posts p on p.id = r.post_id
       where r.status = 'pending' and p.state in ('pending','published') ${o.locale ? sql`and r.content_locale = ${o.locale}` : sql``}
       order by r.created_at asc, r.id asc limit ${limit} offset ${offset}`);
    return r.rows;
  }

  /** Published posts for moderation (newest first), showing the live approved text. Paginated and optionally filtered by content locale; never exposes contact data. */
  async published(options: { limit?: number; offset?: number; locale?: string } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const offset = Math.min(Math.max(options.offset ?? 0, 0), 100_000);
    const r = await this.db.execute(sql`
      select p.handle, p.kind, p.author_customer_id, r.body, r.content_locale, p.published_at
        from community_customer_posts p join community_customer_post_revisions r on r.id = p.live_revision_id
       where p.state = 'published' ${options.locale ? sql`and r.content_locale = ${options.locale}` : sql``}
       order by p.published_at desc, p.id desc limit ${limit} offset ${offset}`);
    return r.rows;
  }

  /** Moderator decision on one pending revision. Approve makes it the live revision; reject keeps any earlier live revision. */
  async decide(moderatorUserId: string, revisionId: string, decision: { approve: true } | { approve: false; reasonCode: NetworkReasonCode }) {
    if (!z.string().uuid().safeParse(revisionId).success) throw NOT_FOUND();
    if (!decision.approve && !isNetworkReasonCode(decision.reasonCode)) throw new AppError('A valid reason is required.', 400, 'VALIDATION_ERROR');
    const rev = await this.db.execute(sql`
      select r.id, r.post_id, p.state, p.published_at, p.author_customer_id, p.handle from community_customer_post_revisions r join community_customer_posts p on p.id = r.post_id
       where r.id = ${revisionId}::uuid and r.status = 'pending' for update of r`);
    const row = rev.rows[0] as { id: string; post_id: string; state: string; published_at: Date | null; author_customer_id: string; handle: string } | undefined;
    if (!row || !['pending', 'published'].includes(row.state)) throw NOT_FOUND();
    if (decision.approve) {
      await this.db.execute(sql`update community_customer_post_revisions set status = 'superseded' where post_id = ${row.post_id}::uuid and status = 'approved'`);
      await this.db.execute(sql`update community_customer_post_revisions set status = 'approved', decided_by = ${moderatorUserId}::uuid, decided_at = now() where id = ${row.id}::uuid`);
      await this.db.execute(sql`
        update community_customer_posts set state = 'published', live_revision_id = ${row.id}::uuid, published_at = coalesce(published_at, now()), state_changed_at = now()
         where id = ${row.post_id}::uuid`);
    } else {
      await this.db.execute(sql`update community_customer_post_revisions set status = 'rejected', decided_by = ${moderatorUserId}::uuid, decided_at = now(), reason_code = ${decision.reasonCode} where id = ${row.id}::uuid`);
      if (row.state === 'pending') {
        await this.db.execute(sql`update community_customer_posts set state = 'rejected', state_changed_at = now() where id = ${row.post_id}::uuid`);
      }
    }
    await emitCommunityNotification(this.db, { recipientId: row.author_customer_id, kind: 'moderation_outcome', subjectKind: 'post', subjectHandle: row.handle, outcome: decision.approve ? 'approved' : 'rejected', dedupeKey: `mod:post:${row.id}:${decision.approve ? 'approved' : 'rejected'}` });
    return { decided: true as const };
  }

  /** Platform removal of a published post (takedown after report); author deletion uses withdraw. */
  async remove(handle: string): Promise<{ removed: true }> {
    const r = await this.db.execute(sql`update community_customer_posts set state = 'removed', state_changed_at = now() where handle = ${handleOf(handle)} and state in ('pending','published') returning id, author_customer_id`);
    const row = r.rows[0] as { id: string; author_customer_id: string } | undefined;
    if (!row) throw NOT_FOUND();
    await emitCommunityNotification(this.db, { recipientId: row.author_customer_id, kind: 'moderation_outcome', subjectKind: 'post', subjectHandle: handleOf(handle), outcome: 'removed', dedupeKey: `mod:post:${row.id}:removed` });
    return { removed: true };
  }
}
