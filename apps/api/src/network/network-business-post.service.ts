import { publishedLogoAssetIdSql, verifiedBusinessSql, type BusinessIdentity } from './network-business-identity';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { networkPosts, networkPostRevisions, NETWORK_DEFAULT_EXPIRY_DAYS } from '../db/schema/network-posts';
import { businessPublicProfiles } from '../db/schema/business-profiles';
import { businesses } from '../db/schema/businesses';
import { businessAssets } from '../db/schema/business-assets';
import { AppError } from '../lib/errors';
import { CommunityPublicationService } from './community-publication.service';
import { readCommunityEntitlement } from './community-access';
import type { PublicationParameters } from '@echo-grid-feedback/shared-types';
import { assertEditWindowOpen, editWindowFor } from './network-edit-window';
import { newProfileHandle } from '../business-profile/profile-handle';
import {
  computeContentDigest, newNetworkHandle, normalizeBusinessContent, NetworkContentError, type NetworkContentInput,
} from './network-post';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** C-2 (NETWORK-00 section 11): a low daily cap, set after a pilot. A constant here so the Owner can change it without a schema change. */
export const NETWORK_BUSINESS_DAILY_POST_CAP = 5;

/** Optional configuration override (whole number 1..100); anything else falls back to the default. Never client-controlled. */
export function resolveDailyPostCap(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw)) return NETWORK_BUSINESS_DAILY_POST_CAP;
  const n = Number.parseInt(raw, 10);
  return n >= 1 && n <= 100 ? n : NETWORK_BUSINESS_DAILY_POST_CAP;
}

/** MEDIA-02F: the closed category set now lives in the shared package (identifier only; labels and icons are presentation). The earlier unused 8-name list is superseded. */
export { BUSINESS_POST_CATEGORIES } from '@echo-grid-feedback/shared-types';

export type BusinessPostView = {
  handle: string;
  state: 'unpublished' | 'published' | 'suspended' | 'withdrawn' | 'archived';
  /** The customer-visible lifecycle in one word: draft, awaiting_review, changes_rejected, live, suspended or archived. */
  stage: 'draft' | 'awaiting_review' | 'rejected' | 'live' | 'suspended' | 'archived';
  latestRevisionNo: number;
  latestStatus: 'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded';
  /** The reason a moderator gave when rejecting (a code from the shared list), only for a rejected revision. */
  reasonCode: string | null;
  /** MEDIA-02F: optional headline (at most 120 characters) and category identifier; null for untitled or uncategorised history. */
  title: string | null;
  category: string | null;
  body: string;
  linkUrl: string | null;
  contentLocale: string;
  /** The attached image (a registry asset id), or null. Bytes are served by the dedicated image routes, never by this id alone. */
  imageAssetId: string | null;
  /** The ORIGINAL publication time (set once; an edit, re-approval, archive or restore never moves it), or null when never published. */
  publishedAt: string | null;
  /** OPS-COR-01B: original publication + 24 hours, or null for a post that was never published. Display only; the server re-checks on every change. */
  editableUntil: string | null;
  /** Whole seconds of editing time left at the moment of this response (0 when closed). */
  editRemainingSeconds: number;
  /** True when an edit would be accepted right now. */
  editable: boolean;
  canArchive: boolean;
  canRestore: boolean;
  expiresAt: string | null;
  createdAt: string;
  /**
   * COMMUNITY-SCREEN-WEB-01: the server's own publication decision for the latest revision (code-owned reason codes only, never wording), or null when none was
   * recorded (the control was off, or migration 0160 is not applied). The browser only displays it; it never decides anything.
   */
  publication: { outcome: 'publish_direct' | 'route_to_review' | 'correction_required'; reasons: string[] } | null;
};

export type PostEligibility = {
  businessActive: boolean;
  /** `none` = the business has never opened its public profile. */
  publicationState: 'none' | 'unpublished' | 'published' | 'withdrawn' | 'suspended';
  profilePublished: boolean;
  canPrepareDrafts: boolean;
  canSubmit: boolean;
  missing: ('business_active' | 'profile_published' | 'paid_plan')[];
  /** TSL-COMMUNITY-ACCESS-R01: server-derived. The active self-service policy requires a paid plan and this business holds none (nothing about the plan itself is disclosed). */
  planRequired?: boolean;
  /** MEDIA-FINAL-01C: server-derived. `restricted` = the business or its public profile is suspended; `pending_review` = the profile is awaiting platform review. The page never decides this. */
  state?: 'eligible' | 'missing_requirements' | 'pending_review' | 'restricted';
  /** MEDIA-FINAL-01A: the business's authoritative publisher identity (logo asset id and verified status). */
  identity?: BusinessIdentity;
};

const notFound = () => new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
/** 403 with the SAME stable code the other paid features use; the response never names a plan or a price. */
const planRequired = () => new AppError('Your plan does not include publishing to Community.', 403, 'ENTITLEMENT_REQUIRED');
const conflict = (message: string, code = 'NETWORK_STATE_CONFLICT') => new AppError(message, 409, code);

function contentError(error: unknown): never {
  if (error instanceof NetworkContentError) throw new AppError(error.message, 422, 'NETWORK_CONTENT_INVALID', { rule: error.code });
  throw error;
}

/**
 * BCOMM-03: business-authored posts, on the SAME network_* tables and state machines as official posts (no second lifecycle).
 * Every method takes the resolved business id and refuses anything that is not that business's own post with the same generic
 * not-found. The caller has already authorized the actor (business-wide `network:post`, not impersonating). Moderation is NOT here:
 * approval, rejection, suspension and lifting stay in the platform moderation service, which can never be reached with a business role.
 * Database triggers repeat the rules that matter (author != approver, one approver, published profile and active business to go live).
 */
export class NetworkBusinessPostService {
  constructor(
    private readonly db: Database,
    private readonly dailyCap: number = NETWORK_BUSINESS_DAILY_POST_CAP,
    /** COMMUNITY-SCREEN-01E: direct publication. Absent or `enabled: false` = every submitted post waits for a platform approver (the unchanged path). */
    private readonly directPublication: { enabled: boolean; expiryDays?: number } = { enabled: false },
  ) {}

  async list(businessId: string, limit = 50): Promise<BusinessPostView[]> {
    const rows = await this.db.execute(sql`
      SELECT p.handle, p.state, p.published_at, p.expires_at, p.created_at,
             r.id AS revision_id, r.revision_no, r.status, r.reason_code, r.title, r.category, r.body, r.link_url, r.content_locale, r.image_asset_id
        FROM network_posts p
        JOIN LATERAL (SELECT * FROM network_post_revisions WHERE post_id = p.id ORDER BY revision_no DESC LIMIT 1) r ON true
       WHERE p.business_id = ${businessId} AND p.content_class = 'business'
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ${Math.min(Math.max(limit, 1), 100)}`);
    const list = rows.rows as Record<string, unknown>[];
    const decisions = await this.decisionsFor(list.map((r) => String(r.revision_id)));
    return list.map((row) => toView(row, decisions.get(String(row.revision_id)) ?? null));
  }

  async get(businessId: string, handle: string): Promise<BusinessPostView> {
    const rows = await this.db.execute(sql`
      SELECT p.handle, p.state, p.published_at, p.expires_at, p.created_at,
             r.id AS revision_id, r.revision_no, r.status, r.reason_code, r.title, r.category, r.body, r.link_url, r.content_locale, r.image_asset_id
        FROM network_posts p
        JOIN LATERAL (SELECT * FROM network_post_revisions WHERE post_id = p.id ORDER BY revision_no DESC LIMIT 1) r ON true
       WHERE p.handle = ${handle} AND p.business_id = ${businessId} AND p.content_class = 'business'`);
    const row = (rows.rows as Record<string, unknown>[])[0];
    if (!row) throw notFound();
    return toView(row, (await this.decisionsFor([String(row.revision_id)])).get(String(row.revision_id)) ?? null);
  }

  /** Latest recorded publication decision per revision. Reads nothing when migration 0160 is absent (a missing table is "no decision", never an error). */
  private async decisionsFor(revisionIds: string[]): Promise<Map<string, NonNullable<BusinessPostView['publication']>>> {
    const out = new Map<string, NonNullable<BusinessPostView['publication']>>();
    if (revisionIds.length === 0) return out;
    const exists = await this.db.execute(sql`select to_regclass('public.community_publication_decisions') is not null as ok`);
    if (!(exists.rows as { ok: boolean }[])[0]?.ok) return out;
    const rows = await this.db.execute(sql`
      select distinct on (revision_id) revision_id, outcome, reasons from community_publication_decisions
       where revision_id = any(${sql.raw(`ARRAY[${revisionIds.map((id) => `'${id.replace(/[^0-9a-f-]/gi, '')}'::uuid`).join(',')}]`)})
       order by revision_id, decided_at desc`);
    for (const r of rows.rows as { revision_id: string; outcome: string; reasons: unknown }[]) {
      if (r.outcome !== 'publish_direct' && r.outcome !== 'route_to_review' && r.outcome !== 'correction_required') continue;
      out.set(r.revision_id, { outcome: r.outcome, reasons: Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string') : [] });
    }
    return out;
  }

  /**
   * NETWORK-00 C-3 (author's view, applied as the safer default until the Owner rules otherwise): a business post may link only to the website
   * on its PUBLISHED profile (the same host or one of its subdomains), which limits phishing. A business with no published website cannot link.
   */
  private async assertLinkAllowed(businessId: string, linkUrl: string | null): Promise<void> {
    if (!linkUrl) return;
    const rows = await this.db.execute(sql`
      select r.website_url from business_public_profiles p join business_profile_revisions r on r.id = p.published_revision_id
       where p.business_id = ${businessId}::uuid and p.publication_state = 'published'`);
    const website = (rows.rows as { website_url: string | null }[])[0]?.website_url;
    const allowed = (() => {
      try {
        if (!website) return false;
        const site = new URL(website).hostname.toLowerCase().replace(/^www\./, '');
        const host = new URL(linkUrl).hostname.toLowerCase();
        return host === site || host === `www.${site}` || host.endsWith(`.${site}`);
      } catch {
        return false;
      }
    })();
    if (!allowed) throw new AppError('A post link must point to your business website.', 422, 'NETWORK_LINK_DOMAIN');
  }

  async createDraft(businessId: string, authorId: string, input: NetworkContentInput): Promise<BusinessPostView> {
    const content = this.validate(input);
    await this.assertLinkAllowed(businessId, content.linkUrl);
    const digest = await computeContentDigest(content);
    const handle = await this.db.transaction(async (tx) => {
      // A DRAFT is private working text: it needs an active business, NOT a published profile. The post row has a foreign key to the
      // profile row, so an unpublished profile row is created on first use (the same row the profile editor creates; it publishes nothing).
      const [business] = await tx.select({ status: businesses.status }).from(businesses).where(eq(businesses.id, businessId));
      if (!business || business.status !== 'active') {
        throw conflict('Your business is not active, so posts cannot be prepared.', 'NETWORK_BUSINESS_INACTIVE');
      }
      await tx.insert(businessPublicProfiles).values({ businessId, profileHandle: newProfileHandle(), createdBy: authorId, updatedBy: authorId })
        .onConflictDoNothing({ target: businessPublicProfiles.businessId });
      // Serialise the daily cap per business so two concurrent drafts cannot both pass it.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'network-business-cap:' + businessId}, 0))`);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(networkPosts)
        .where(and(eq(networkPosts.businessId, businessId), sql`${networkPosts.createdAt} > now() - interval '24 hours'`)) as [{ n: number }];
      if (n >= this.dailyCap) {
        throw new AppError('The daily post limit for your business has been reached. Try again tomorrow.', 429, 'NETWORK_DAILY_CAP');
      }
      await this.assertImage(tx, businessId, content.imageAssetId ?? null);
      const [post] = await tx.insert(networkPosts).values({
        handle: newNetworkHandle(), contentClass: 'business', businessId, authorUserId: authorId,
      }).returning();
      await tx.insert(networkPostRevisions).values({
        postId: post!.id, revisionNo: 1, ...content, contentDigest: digest, createdBy: authorId,
      });
      return post!.handle;
    });
    return this.get(businessId, handle);
  }

  /** Edits the open draft in place, or opens revision n+1 when the latest revision is decided (so a published post can be re-edited without leaving the feed). */
  async saveDraft(businessId: string, handle: string, actorId: string, input: NetworkContentInput): Promise<BusinessPostView> {
    const content = this.validate(input);
    await this.assertLinkAllowed(businessId, content.linkUrl);
    const digest = await computeContentDigest(content);
    await this.db.transaction(async (tx) => {
      const post = await this.lockOwn(tx, businessId, handle);
      if (post.state === 'withdrawn') throw conflict('An archived post cannot be edited.');
      await assertEditWindowOpen(tx, post.id);
      await this.assertImage(tx, businessId, content.imageAssetId ?? null);
      const [draft] = await tx.select().from(networkPostRevisions)
        .where(and(eq(networkPostRevisions.postId, post.id), eq(networkPostRevisions.status, 'draft'))).for('update');
      if (draft) {
        await tx.update(networkPostRevisions).set({ ...content, contentDigest: digest }).where(eq(networkPostRevisions.id, draft.id));
        return;
      }
      const [submitted] = await tx.select({ id: networkPostRevisions.id }).from(networkPostRevisions)
        .where(and(eq(networkPostRevisions.postId, post.id), eq(networkPostRevisions.status, 'submitted')));
      if (submitted) throw conflict('This post is awaiting review. You can edit it again once it has been decided.');
      const [latest] = await tx.select({ n: sql<number>`coalesce(max(${networkPostRevisions.revisionNo}), 0)` })
        .from(networkPostRevisions).where(eq(networkPostRevisions.postId, post.id));
      await tx.insert(networkPostRevisions).values({
        postId: post.id, revisionNo: (latest?.n ?? 0) + 1, ...content, contentDigest: digest, createdBy: actorId,
      });
    });
    return this.get(businessId, handle);
  }

  /**
   * What stands between this business and (a) preparing drafts, (b) submitting for review. Community posting reads the business PUBLIC PROFILE
   * publication state; Business Network (B2B) participation, terms, verification and plan are separate and are NOT consulted here.
   */
  async eligibility(businessId: string): Promise<PostEligibility> {
    const base = await this.readEligibility(this.db, businessId);
    // MEDIA-FINAL-01A/01C: the five-way state and the authoritative identity are derived HERE, from the database, never by the page.
    const res = await this.db.execute(sql`
      select b.status as business_status,
             exists (select 1 from business_profile_revisions r where r.business_id = b.id and r.status = 'submitted') as profile_pending,
             ${publishedLogoAssetIdSql(sql`b.id`)} as logo_asset_id,
             ${verifiedBusinessSql(sql`b.id`)} as verified
        from businesses b where b.id = ${businessId}::uuid`);
    const x = (res.rows as { business_status: string; profile_pending: boolean; logo_asset_id: string | null; verified: boolean }[])[0];
    const restricted = x?.business_status === 'suspended' || base.publicationState === 'suspended';
    const state: PostEligibility['state'] = restricted ? 'restricted'
      : base.canSubmit ? 'eligible'
        : base.planRequired ? 'missing_requirements'
        : base.businessActive && x?.profile_pending ? 'pending_review' : 'missing_requirements';
    return { ...base, state, identity: { logoAssetId: x?.logo_asset_id ?? null, verified: x?.verified === true } };
  }

  /**
   * TSL-COMMUNITY-ACCESS-R01: the ACTIVE, independently approved publication bundle decides whether a published public profile and a paid plan are needed.
   * With the direct-publication control closed, or no active bundle, or a bundle that sets neither flag, behaviour is exactly the pre-existing one.
   */
  private async policy(runner: Pick<Database, 'select'>): Promise<PublicationParameters | null> {
    if (!this.directPublication.enabled) return null;
    return (await new CommunityPublicationService(runner as unknown as Database, this.directPublication).activeBundle())?.parameters ?? null;
  }

  private async readEligibility(runner: Pick<Database, 'select'>, businessId: string): Promise<PostEligibility> {
    const params = await this.policy(runner);
    const [row] = await runner.select({ status: businesses.status, state: businessPublicProfiles.publicationState })
      .from(businesses).leftJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, businesses.id)).where(eq(businesses.id, businessId));
    const businessActive = row?.status === 'active';
    const publicationState = (row?.state ?? 'none') as PostEligibility['publicationState'];
    const profilePublished = publicationState === 'published';
    const missing: PostEligibility['missing'] = [];
    if (!businessActive) missing.push('business_active');
    const profileNeeded = params?.requirePublishedProfile !== false;
    if (profileNeeded && !profilePublished) missing.push('profile_published');
    const planRequired = params?.requirePaidPlan === true && !(await readCommunityEntitlement(runner, businessId));
    if (planRequired) missing.push('paid_plan');
    return { businessActive, publicationState, profilePublished, canPrepareDrafts: businessActive, canSubmit: missing.length === 0, missing, ...(params?.requirePaidPlan === true ? { planRequired } : {}) };
  }

  /** Submit for platform review. The business must have a PUBLISHED profile and be active at this moment (and again, in the database, when it goes live). */
  async submit(businessId: string, handle: string, actorId?: string): Promise<BusinessPostView> {
    await this.db.transaction(async (tx) => {
      const post = await this.lockOwn(tx, businessId, handle);
      if (post.state === 'withdrawn') throw conflict('An archived post cannot be submitted.');
      await assertEditWindowOpen(tx, post.id);
      const requirements = await this.readEligibility(tx, businessId);
      if (!requirements.businessActive) {
        throw conflict('Your business is not active, so posts cannot be submitted.', 'NETWORK_BUSINESS_INACTIVE');
      }
      if (requirements.missing.includes('profile_published')) {
        throw new AppError('Your business profile must be published before posts can be submitted.', 409, 'NETWORK_PROFILE_NOT_PUBLISHED', { publicationState: requirements.publicationState });
      }
      if (requirements.planRequired) throw planRequired();
      const [draft] = await tx.select().from(networkPostRevisions)
        .where(and(eq(networkPostRevisions.postId, post.id), eq(networkPostRevisions.status, 'draft'))).for('update');
      if (!draft) throw conflict('There is no draft to submit.');
      await this.assertImage(tx, businessId, draft.imageAssetId);
      const digest = await computeContentDigest({ title: draft.title, category: draft.category, body: draft.body, linkUrl: draft.linkUrl, contentLocale: draft.contentLocale as 'en', imageAssetId: draft.imageAssetId });
      if (digest !== draft.contentDigest) throw new AppError('The content changed after it was prepared.', 409, 'NETWORK_DIGEST_MISMATCH');
      const [submitted] = await tx.update(networkPostRevisions).set({ status: 'submitted', submittedAt: sql`now()` }).where(eq(networkPostRevisions.id, draft.id)).returning();
      // COMMUNITY-SCREEN-01E: with the control closed this returns `skipped` without reading anything. Otherwise an eligible post is published by rule; every other
      // outcome leaves the revision `submitted` for a platform approver. A correction aborts the whole submission (the draft stays a draft).
      const outcome = await new CommunityPublicationService(tx as unknown as Database, { enabled: this.directPublication.enabled, dailyCap: this.dailyCap, expiryDays: this.directPublication.expiryDays })
        .attempt({ businessId, post, revision: submitted!, actorId: actorId ?? post.authorUserId });
      if (outcome.kind === 'correction_required') {
        throw new AppError('Fix the highlighted items before submitting.', 422, 'NETWORK_CORRECTION_REQUIRED', { checks: outcome.checkIds });
      }
    });
    return this.get(businessId, handle);
  }

  /**
   * OPS-COR-01B. Archiving is NOT deletion. A published post leaves the feed at once and moves to the Archived section; its revisions, engagement
   * records and original publication time stay, and it can be restored (see `restore`). A never-published draft is discarded (`withdrawn`, as before).
   * A suspended post is a moderation matter and cannot be archived by its publisher. Archiving is allowed at any time; it is editing that expires.
   */
  async archive(businessId: string, handle: string): Promise<BusinessPostView> {
    await this.db.transaction(async (tx) => {
      const post = await this.lockOwn(tx, businessId, handle);
      if (post.state === 'withdrawn' || post.state === 'archived') return;
      if (post.state === 'suspended') throw conflict('A suspended post is held by moderation and cannot be archived.', 'NETWORK_POST_SUSPENDED');
      const next = post.state === 'published' ? 'archived' : 'withdrawn';
      await tx.update(networkPosts).set({ state: next, pinned: false, stateChangedAt: sql`now()` }).where(eq(networkPosts.id, post.id));
    });
    return this.get(businessId, handle);
  }

  /** Returns an archived post to the feed with a fresh expiry. The business and its public profile must still be eligible; the original publication time is untouched. */
  async restore(businessId: string, handle: string): Promise<BusinessPostView> {
    await this.db.transaction(async (tx) => {
      const post = await this.lockOwn(tx, businessId, handle);
      if (post.state === 'published') return;
      if (post.state !== 'archived') throw conflict('Only an archived post can be restored.', 'NETWORK_STATE_CONFLICT');
      const requirements = await this.readEligibility(tx, businessId);
      if (!requirements.businessActive) throw conflict('Your business is not active, so posts cannot be restored.', 'NETWORK_BUSINESS_INACTIVE');
      if (requirements.missing.includes('profile_published')) {
        throw new AppError('Your business profile must be published before a post can be restored.', 409, 'NETWORK_PROFILE_NOT_PUBLISHED', { publicationState: requirements.publicationState });
      }
      if (requirements.planRequired) throw planRequired();
      const days = this.directPublication.expiryDays ?? NETWORK_DEFAULT_EXPIRY_DAYS;
      await tx.update(networkPosts).set({ state: 'published', stateChangedAt: sql`now()`, expiresAt: sql`now() + make_interval(days => ${days})` }).where(eq(networkPosts.id, post.id));
    });
    return this.get(businessId, handle);
  }

  /** The post's full revision history for its owner (read-only, newest first). Platform audit reads the same rows through moderation history. */
  async revisions(businessId: string, handle: string) {
    const post = await this.db.select({ id: networkPosts.id }).from(networkPosts)
      .where(and(eq(networkPosts.handle, handle), eq(networkPosts.businessId, businessId), eq(networkPosts.contentClass, 'business')));
    if (!post[0]) throw notFound();
    const rows = await this.db.select().from(networkPostRevisions).where(eq(networkPostRevisions.postId, post[0].id)).orderBy(desc(networkPostRevisions.revisionNo));
    return rows.map((r) => ({
      revisionNo: r.revisionNo, status: r.status, title: r.title, body: r.body, contentLocale: r.contentLocale, contentDigest: r.contentDigest,
      createdAt: r.createdAt.toISOString(), submittedAt: r.submittedAt?.toISOString() ?? null, decidedAt: r.decidedAt?.toISOString() ?? null, decisionBasis: r.decisionBasis,
    }));
  }

  async idOf(businessId: string, handle: string): Promise<string> {
    const [row] = await this.db.select({ id: networkPosts.id }).from(networkPosts)
      .where(and(eq(networkPosts.handle, handle), eq(networkPosts.businessId, businessId), eq(networkPosts.contentClass, 'business')));
    if (!row) throw notFound();
    return row.id;
  }

  /** An attached image must be the business's OWN, READY `post_image` asset. Anything else is refused with one stable code (no probing of other businesses' assets). */
  private async assertImage(runner: Pick<Database, 'select'>, businessId: string, assetId: string | null): Promise<void> {
    if (assetId === null) return;
    const [asset] = await runner.select({ id: businessAssets.id }).from(businessAssets)
      .where(and(eq(businessAssets.id, assetId), eq(businessAssets.businessId, businessId), eq(businessAssets.kind, 'post_image'), eq(businessAssets.status, 'ready')));
    if (!asset) throw new AppError('The attached image is not available. Upload it again.', 422, 'NETWORK_IMAGE_INVALID');
  }

  private validate(input: NetworkContentInput) {
    try {
      return normalizeBusinessContent(input);
    } catch (error) {
      return contentError(error);
    }
  }

  private async lockOwn(tx: Tx, businessId: string, handle: string) {
    const [post] = await tx.select().from(networkPosts)
      .where(and(eq(networkPosts.handle, handle), eq(networkPosts.businessId, businessId), eq(networkPosts.contentClass, 'business')))
      .orderBy(desc(networkPosts.createdAt)).for('update');
    if (!post) throw notFound();
    return post;
  }
}

function toView(row: Record<string, unknown>, publication: BusinessPostView['publication'] = null): BusinessPostView {
  const state = row.state as BusinessPostView['state'];
  const latestStatus = row.status as BusinessPostView['latestStatus'];
  const stage: BusinessPostView['stage'] =
    state === 'withdrawn' || state === 'archived' ? 'archived'
    : state === 'suspended' ? 'suspended'
    : state === 'published' && latestStatus !== 'submitted' && latestStatus !== 'draft' ? 'live'
    : latestStatus === 'submitted' ? 'awaiting_review'
    : latestStatus === 'rejected' ? 'rejected'
    : state === 'published' ? 'live'
    : 'draft';
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? new Date(v).toISOString() : null);
  const windowState = editWindowFor(iso(row.published_at));
  return {
    handle: String(row.handle), state, stage, latestRevisionNo: Number(row.revision_no), latestStatus,
    reasonCode: latestStatus === 'rejected' ? (row.reason_code as string | null) : null,
    title: (row.title as string | null) ?? null, category: (row.category as string | null) ?? null,
    body: String(row.body), linkUrl: (row.link_url as string | null) ?? null, contentLocale: String(row.content_locale), imageAssetId: (row.image_asset_id as string | null) ?? null,
    publishedAt: iso(row.published_at), editableUntil: windowState.editableUntil, editRemainingSeconds: windowState.remainingSeconds,
    editable: windowState.open && state !== 'withdrawn' && state !== 'suspended' && latestStatus !== 'submitted',
    canArchive: state === 'published', canRestore: state === 'archived',
    expiresAt: iso(row.expires_at), createdAt: iso(row.created_at)!, publication,
  };
}
