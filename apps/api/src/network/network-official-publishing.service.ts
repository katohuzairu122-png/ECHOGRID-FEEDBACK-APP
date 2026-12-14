import { resolveNetworkAuthority } from '../platform/network-authority';
import type { PlatformRole } from '../db/schema/users';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  evaluateOfficialScreening, type OfficialScreeningContext, type OfficialScreeningOutcome, type OfficialScreeningResult, type ScreeningPolicy,
} from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import {
  networkPosts, networkPostRevisions, networkOfficialPublications, NETWORK_DEFAULT_EXPIRY_DAYS,
} from '../db/schema/network-posts';
import { AppError } from '../lib/errors';
import { CommunityScreeningService } from './community-screening.service';
import { assertEditWindowOpen } from './network-edit-window';
import { computeContentDigest, normalizeOfficialContent, NetworkContentError, type NetworkContentInput } from './network-post';

type Queryable = Pick<Database, 'execute'>;

export type PublishDirectOutcome =
  | { status: 'published'; outcome: 'PASS'; revisionId: string; publishedAt: string; expiresAt: string; supersededRevisionId: string | null; screening: OfficialScreeningResult }
  | { status: 'pending_review'; outcome: 'REVIEW_REQUIRED'; revisionId: string; screening: OfficialScreeningResult }
  | { status: 'draft'; outcome: Exclude<OfficialScreeningOutcome, 'PASS' | 'REVIEW_REQUIRED' | 'SCREENING_UNAVAILABLE'>; revisionId: string; screening: OfficialScreeningResult }
  | { status: 'already_published'; outcome: 'PASS'; revisionId: string };

const notFound = () => new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');

/**
 * MEDIA-01A/D. Official direct publication. The route has already required `network:publish_direct` (code-owned, re-resolved per request; impersonation
 * refused). This service then: re-validates the stored draft, runs the AUTHORITATIVE risk-based screening from facts read here (never anything the browser
 * claims), and publishes ONLY on PASS, in one transaction under row locks, by writing the append-only official-publication evidence that the database
 * guards (migration 0163) re-check. REVIEW_REQUIRED hands the revision to the existing two-approver queue; CORRECTION_REQUIRED and BLOCKED change nothing;
 * a screening that cannot be completed is a 503, never an implied pass. Edits publish as new revisions; the previous live revision is superseded only
 * together with the new one going live, so a failed or rejected revision never replaces approved content.
 */
export class NetworkOfficialPublishingService {
  constructor(private readonly db: Database, private readonly expiryDays = NETWORK_DEFAULT_EXPIRY_DAYS) {}

  /** Stateless authoritative preview of unsaved content: writes nothing. */
  async preview(actorId: string, input: NetworkContentInput, excludePostId: string | null = null): Promise<OfficialScreeningResult> {
    void actorId;
    return this.screen(this.db, input, excludePostId);
  }

  private async policy(): Promise<ScreeningPolicy> {
    try { return await new CommunityScreeningService(this.db).activePolicy(); } catch { throw new AppError('Screening is temporarily unavailable.', 503, 'SCREENING_UNAVAILABLE'); }
  }

  /** Facts only the server knows. A lookup that fails leaves the field undefined, which yields SCREENING_UNAVAILABLE (safe failure). */
  async context(db: Queryable, mentions: readonly string[], excludePostId: string | null): Promise<OfficialScreeningContext> {
    const ctx: { resolvedMentions?: string[]; recentBodies?: string[] } = {};
    try {
      const rows = mentions.length === 0 ? [] : (await db.execute(sql`
        select b.slug from businesses b join business_public_profiles p on p.business_id = b.id
         where p.publication_state = 'published' and b.status = 'active' and not b.is_deleted and b.deleted_at is null and b.slug in (${sql.join(mentions.map((x) => sql`${x}`), sql`, `)})`)).rows as { slug: string }[];
      ctx.resolvedMentions = rows.map((r) => r.slug);
    } catch { /* stays undefined */ }
    try {
      const exclude = excludePostId ? sql`and p.id <> ${excludePostId}::uuid` : sql``;
      const rows = (await db.execute(sql`
        select r.body from network_posts p
          join lateral (select body from network_post_revisions where post_id = p.id order by revision_no desc limit 1) r on true
         where p.content_class = 'official' and p.created_at > now() - interval '14 days' ${exclude}
         order by p.created_at desc limit 50`)).rows as { body: string }[];
      ctx.recentBodies = rows.map((r) => r.body);
    } catch { /* stays undefined */ }
    return ctx;
  }

  private async screen(db: Queryable & Database, input: NetworkContentInput, excludePostId: string | null): Promise<OfficialScreeningResult> {
    const policy = await this.policy();
    const probe = evaluateOfficialScreening({ title: input.title, body: input.body, contentLocale: input.contentLocale }, {}, policy);
    return evaluateOfficialScreening({ title: input.title, body: input.body, contentLocale: input.contentLocale }, await this.context(db, probe.mentions, excludePostId), policy);
  }

  async publishDirect(handle: string, actorId: string, role: PlatformRole): Promise<PublishDirectOutcome> {
    return this.db.transaction(async (tx) => {
      // MEDIA-01-RBAC-01: authority is re-resolved INSIDE the transaction with row locks, so a revocation either commits first (and is seen here) or
      // waits for this publication to finish; a stale session, token or previously opened form can never publish. A compliant screening never substitutes for this.
      const authority = await resolveNetworkAuthority(tx as unknown as Parameters<typeof resolveNetworkAuthority>[0], actorId, role, { lock: true });
      if (!authority.permissions.has('network:publish_direct')) {
        throw new AppError('Official publishing authority is required.', 403, 'PLATFORM_PERMISSION_DENIED', { requiredPermission: 'network:publish_direct' });
      }
      const [found] = await tx.select({ id: networkPosts.id }).from(networkPosts).where(eq(networkPosts.handle, handle));
      if (!found) throw notFound();
      const [post] = await tx.select().from(networkPosts).where(eq(networkPosts.id, found.id)).for('update');
      if (!post || post.contentClass !== 'official' || post.authorUserId !== actorId) throw notFound();
      if (!['unpublished', 'published'].includes(post.state)) throw new AppError('This post cannot be published from its current state.', 409, 'NETWORK_STATE_CONFLICT');
      await assertEditWindowOpen(tx, post.id);

      const [draft] = await tx.select().from(networkPostRevisions)
        .where(and(eq(networkPostRevisions.postId, post.id), eq(networkPostRevisions.status, 'draft'))).for('update');
      if (!draft) {
        // Duplicate submission: the latest revision is already live.
        if (post.liveRevisionId) {
          const [live] = await tx.select().from(networkPostRevisions).where(eq(networkPostRevisions.id, post.liveRevisionId));
          const [latest] = await tx.select({ id: networkPostRevisions.id }).from(networkPostRevisions)
            .where(eq(networkPostRevisions.postId, post.id)).orderBy(desc(networkPostRevisions.revisionNo)).limit(1);
          if (live && latest?.id === live.id && post.state === 'published') return { status: 'already_published' as const, outcome: 'PASS' as const, revisionId: live.id };
        }
        throw new AppError('There is no draft to publish.', 409, 'NETWORK_STATE_CONFLICT');
      }
      const digest = await computeContentDigest({ title: draft.title, body: draft.body, linkUrl: draft.linkUrl, contentLocale: draft.contentLocale as 'en', imageAssetId: draft.imageAssetId });
      if (digest !== draft.contentDigest) throw new AppError('The content changed after it was prepared.', 409, 'NETWORK_DIGEST_MISMATCH');
      try {
        normalizeOfficialContent({ title: draft.title, body: draft.body, linkUrl: draft.linkUrl, contentLocale: draft.contentLocale });
      } catch (error) {
        if (error instanceof NetworkContentError) {
          const screening = await this.screen(tx as unknown as Queryable & Database, draft, post.id);
          return { status: 'draft' as const, outcome: 'CORRECTION_REQUIRED' as const, revisionId: draft.id, screening };
        }
        throw error;
      }

      const screening = await this.screen(tx as unknown as Queryable & Database, draft, post.id);
      if (screening.outcome === 'SCREENING_UNAVAILABLE') throw new AppError('Screening could not be completed. Nothing was published; try again.', 503, 'SCREENING_UNAVAILABLE');
      if (screening.outcome === 'REVIEW_REQUIRED') {
        await tx.update(networkPostRevisions).set({ status: 'submitted', submittedAt: sql`now()` }).where(eq(networkPostRevisions.id, draft.id));
        return { status: 'pending_review' as const, outcome: 'REVIEW_REQUIRED' as const, revisionId: draft.id, screening };
      }
      if (screening.outcome !== 'PASS') return { status: 'draft' as const, outcome: screening.outcome, revisionId: draft.id, screening };

      await tx.update(networkPostRevisions).set({ status: 'submitted', submittedAt: sql`now()` }).where(eq(networkPostRevisions.id, draft.id));
      const [evidence] = await tx.insert(networkOfficialPublications).values({
        revisionId: draft.id, postId: post.id, publisherUserId: actorId, contentDigest: draft.contentDigest,
        screeningOutcome: 'PASS', policyVersion: screening.policyVersion, findings: screening.findings.map((f) => f.code),
        authorityBasis: authority.isOwner ? 'owner' : 'delegation', delegationId: authority.isOwner ? null : authority.delegationId,
      }).returning({ id: networkOfficialPublications.id });
      if (post.liveRevisionId) await tx.update(networkPostRevisions).set({ status: 'superseded' }).where(eq(networkPostRevisions.id, post.liveRevisionId));
      await tx.update(networkPostRevisions).set({ status: 'approved', decidedAt: sql`now()`, decisionBasis: 'official_direct', officialPublicationId: evidence!.id })
        .where(eq(networkPostRevisions.id, draft.id));
      const [published] = await tx.update(networkPosts).set({
        state: 'published', liveRevisionId: draft.id, publishedAt: post.publishedAt && post.state === 'published' ? post.publishedAt : sql`now()`,
        expiresAt: sql`now() + make_interval(days => ${this.expiryDays})`, stateChangedAt: sql`now()`,
      }).where(eq(networkPosts.id, post.id)).returning();
      return {
        status: 'published' as const, outcome: 'PASS' as const, revisionId: draft.id, publishedAt: published!.publishedAt!.toISOString(),
        expiresAt: published!.expiresAt!.toISOString(), supersededRevisionId: post.liveRevisionId, screening,
      };
    });
  }

  /**
   * The publisher's own official posts with accurate status. `displayStatus` is derived, never assumed: a post is `published` only when its state is
   * published, its live revision is approved and it has not expired; a draft or submitted revision is shown as exactly that.
   */
  async list(actorId: string, tab: 'drafts' | 'published' | 'pending' | 'restricted' | 'rejected' | 'archived' | 'withdrawn' | 'all', limit = 50) {
    const rows = (await this.db.execute(sql`
      select p.handle, p.state, p.pinned, p.published_at, p.expires_at, p.state_changed_at, p.created_at,
             lr.id as latest_id, lr.revision_no, lr.status as latest_status, lr.title, lr.content_locale, lr.decision_basis, lr.reason_code, lr.submitted_at,
             left(lr.body, 240) as excerpt,
             (p.state = 'published' and p.expires_at is not null and p.expires_at <= now()) as expired,
             (select count(*)::int from network_revision_approvals a where a.revision_id = lr.id) as approvals
        from network_posts p
        join lateral (select * from network_post_revisions where post_id = p.id order by revision_no desc limit 1) lr on true
       where p.content_class = 'official' and p.author_user_id = ${actorId}::uuid
       order by p.created_at desc limit ${Math.min(Math.max(limit, 1), 200)}`)).rows as Array<Record<string, unknown>>;
    const items = rows.map((r) => {
      const state = r.state as string; const latest = r.latest_status as string;
      const displayStatus = state === 'withdrawn' ? 'withdrawn' : state === 'archived' ? 'archived' : state === 'suspended' ? 'restricted'
        : state === 'published' ? (r.expired ? 'expired' : latest === 'draft' ? 'published_with_draft_edit' : latest === 'submitted' ? 'published_with_pending_edit' : 'published')
          : latest === 'draft' ? 'draft' : latest === 'submitted' ? 'pending_review' : latest === 'rejected' ? 'rejected' : 'draft';
      return {
        handle: r.handle as string, title: (r.title as string | null) ?? null, excerpt: r.excerpt as string, contentLocale: r.content_locale as string, state, displayStatus,
        pinned: r.pinned as boolean, revisionNo: r.revision_no as number, latestRevisionStatus: latest, decisionBasis: r.decision_basis as string,
        reasonCode: (r.reason_code as string | null) ?? null, approvals: r.approvals as number,
        publishedAt: r.published_at ? new Date(r.published_at as string).toISOString() : null, expiresAt: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
        createdAt: new Date(r.created_at as string).toISOString(),
      };
    });
    const tabs: Record<typeof tab, (i: (typeof items)[number]) => boolean> = {
      all: () => true,
      drafts: (i) => ['draft', 'published_with_draft_edit'].includes(i.displayStatus),
      published: (i) => i.displayStatus.startsWith('published'),
      pending: (i) => ['pending_review', 'published_with_pending_edit'].includes(i.displayStatus),
      restricted: (i) => i.displayStatus === 'restricted',
      rejected: (i) => i.displayStatus === 'rejected',
      archived: (i) => i.displayStatus === 'archived' || i.displayStatus === 'expired',
      withdrawn: (i) => i.displayStatus === 'withdrawn',
    };
    return items.filter(tabs[tab]);
  }

  /** One post of this author with its revision history and publication evidence (codes only; no reviewer or reporter identity). */
  async detail(actorId: string, handle: string) {
    const [post] = await this.db.select().from(networkPosts).where(and(eq(networkPosts.handle, handle), eq(networkPosts.authorUserId, actorId), eq(networkPosts.contentClass, 'official')));
    if (!post) throw notFound();
    const revisions = await this.db.select({
      id: networkPostRevisions.id, revisionNo: networkPostRevisions.revisionNo, status: networkPostRevisions.status, title: networkPostRevisions.title,
      body: networkPostRevisions.body, linkUrl: networkPostRevisions.linkUrl, contentLocale: networkPostRevisions.contentLocale, decisionBasis: networkPostRevisions.decisionBasis,
      reasonCode: networkPostRevisions.reasonCode, submittedAt: networkPostRevisions.submittedAt, decidedAt: networkPostRevisions.decidedAt, createdAt: networkPostRevisions.createdAt,
    }).from(networkPostRevisions).where(eq(networkPostRevisions.postId, post.id)).orderBy(desc(networkPostRevisions.revisionNo));
    const evidence = await this.db.select({ revisionId: networkOfficialPublications.revisionId, policyVersion: networkOfficialPublications.policyVersion, createdAt: networkOfficialPublications.createdAt })
      .from(networkOfficialPublications).where(eq(networkOfficialPublications.postId, post.id));
    return {
      handle: post.handle, state: post.state, pinned: post.pinned, liveRevisionId: post.liveRevisionId,
      publishedAt: post.publishedAt?.toISOString() ?? null, expiresAt: post.expiresAt?.toISOString() ?? null, stateChangedAt: post.stateChangedAt.toISOString(),
      revisions: revisions.map((r) => ({ ...r, submittedAt: r.submittedAt?.toISOString() ?? null, decidedAt: r.decidedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() })),
      directPublications: evidence.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    };
  }
}
