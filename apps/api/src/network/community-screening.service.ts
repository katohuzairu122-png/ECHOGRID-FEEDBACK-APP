import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  BUILTIN_SCREENING_POLICY, evaluateScreening, screeningResultCanonical,
  type ScreeningContext, type ScreeningInput, type ScreeningPolicy, type ScreeningResult,
} from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import { networkPosts, networkPostRevisions } from '../db/schema/network-posts';
import { businesses } from '../db/schema/businesses';
import { businessPublicProfiles } from '../db/schema/business-profiles';
import { communityScreeningDecisions, communityScreeningPolicies } from '../db/schema/community-screening';
import { AppError } from '../lib/errors';
import { NETWORK_BUSINESS_DAILY_POST_CAP } from './network-business-post.service';

const policySchema = z.object({
  version: z.string().min(1).max(80),
  maxBodyChars: z.number().int().min(1).max(10000),
  supportedLocales: z.array(z.string().min(2).max(10)).min(1),
  lexiconLocales: z.array(z.string().min(2).max(10)),
  lexicon: z.array(z.object({ id: z.string().min(1), reasonCode: z.string().min(1), locales: z.array(z.string()), patterns: z.array(z.string().min(1).max(300)).max(50) })).max(500),
  spam: z.object({ maxUpperRatio: z.number().min(0).max(1), minLettersForRatio: z.number().int().min(1), maxCharRun: z.number().int().min(2), maxWordRepeat: z.number().int().min(2), maxPunctuationRun: z.number().int().min(2) }),
  duplicate: z.object({ similarReviewAt: z.number().min(0).max(1), shingleSize: z.number().int().min(1).max(6) }),
  imagesRequireReview: z.boolean(),
  termsAcknowledgementRequired: z.boolean(),
}).strict();

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export type RecordedScreening = ScreeningResult & { decisionId: string; recorded: boolean; contentDigest: string };

/**
 * COMMUNITY-SCREEN-01B: the authoritative evaluation. Everything the checker needs is read from the database here; nothing the browser claims about a
 * result is accepted. This service NEVER publishes, approves or changes a post or revision: it reports, and (for a saved draft) records evidence.
 * Failure to evaluate is an error (503), never an implied pass.
 */
export class CommunityScreeningService {
  constructor(private readonly db: Database, private readonly dailyCap: number = NETWORK_BUSINESS_DAILY_POST_CAP, private readonly options: { profileRequired?: boolean } = {}) {}

  /** The active stored policy, or the built-in provisional one when none is active. An active policy that cannot be read or validated fails closed. */
  async activePolicy(): Promise<ScreeningPolicy> {
    const [row] = await this.db.select().from(communityScreeningPolicies).where(eq(communityScreeningPolicies.state, 'active')).limit(1);
    if (!row) return BUILTIN_SCREENING_POLICY;
    const parsed = policySchema.safeParse(row.document);
    if (!parsed.success || parsed.data.version !== row.version) throw new AppError('Screening is temporarily unavailable.', 503, 'SCREENING_UNAVAILABLE');
    try { for (const rule of parsed.data.lexicon) for (const p of rule.patterns) new RegExp(p, 'iu'); } catch { throw new AppError('Screening is temporarily unavailable.', 503, 'SCREENING_UNAVAILABLE'); }
    return parsed.data;
  }

  /** Facts only the server knows, for one business, excluding the post being checked (if any). */
  async context(businessId: string, excludePostId: string | null, policy: ScreeningPolicy, opts: { profileRequired?: boolean } = this.options): Promise<ScreeningContext> {
    const [biz] = await this.db.select({ status: businesses.status, state: businessPublicProfiles.publicationState })
      .from(businesses).leftJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, businesses.id)).where(eq(businesses.id, businessId));
    const site = await this.db.execute(sql`
      select r.website_url from business_public_profiles p join business_profile_revisions r on r.id = p.published_revision_id
       where p.business_id = ${businessId}::uuid and p.publication_state = 'published'`);
    const website = (site.rows as { website_url: string | null }[])[0]?.website_url ?? null;
    let allowedLinkHost: string | null = null;
    try { if (website) allowedLinkHost = new URL(website).hostname.toLowerCase().replace(/^www\./, ''); } catch { allowedLinkHost = null; }
    const exclude = excludePostId ? sql`and p.id <> ${excludePostId}::uuid` : sql``;
    const recent = await this.db.execute(sql`
      select r.body from network_posts p
        join lateral (select body from network_post_revisions where post_id = p.id order by revision_no desc limit 1) r on true
       where p.business_id = ${businessId}::uuid and p.content_class = 'business' and p.created_at > now() - interval '30 days' ${exclude}
       order by p.created_at desc limit 50`);
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(networkPosts)
      .where(and(eq(networkPosts.businessId, businessId), sql`${networkPosts.createdAt} > now() - interval '24 hours'`, excludePostId ? sql`${networkPosts.id} <> ${excludePostId}` : sql`true`)) as [{ n: number }];
    return {
      businessActive: biz?.status === 'active',
      profilePublished: (biz?.state ?? 'none') === 'published',
      ...(opts?.profileRequired === false ? { profileRequired: false } : {}),
      allowedLinkHost,
      recentBodies: (recent.rows as { body: string }[]).map((r) => r.body),
      postsInLast24h: n,
      dailyCap: this.dailyCap,
      // Community terms are not enforced until the Owner approves them (SCR-D8); the policy flag keeps the check not applicable until then.
      termsAcknowledged: policy.termsAcknowledgementRequired ? null : undefined,
    };
  }

  /** Stateless: evaluates unsaved text for the live checklist. Writes nothing, stores nothing. */
  async preview(businessId: string, input: ScreeningInput): Promise<ScreeningResult> {
    const policy = await this.activePolicy();
    return evaluateScreening(input, await this.context(businessId, null, policy), policy);
  }

  /** Evaluates the latest revision of one of this business's own posts and records the decision (idempotent for an identical result). */
  async screenPost(businessId: string, handle: string, actorId: string): Promise<RecordedScreening> {
    const [post] = await this.db.select().from(networkPosts)
      .where(and(eq(networkPosts.handle, handle), eq(networkPosts.businessId, businessId), eq(networkPosts.contentClass, 'business')));
    if (!post) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    if (post.state === 'withdrawn') throw new AppError('An archived post cannot be screened.', 409, 'NETWORK_STATE_CONFLICT');
    const [revision] = await this.db.select().from(networkPostRevisions).where(eq(networkPostRevisions.postId, post.id))
      .orderBy(sql`${networkPostRevisions.revisionNo} desc`).limit(1);
    if (!revision) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    const policy = await this.activePolicy();
    const result = evaluateScreening(
      { title: revision.title, body: revision.body, linkUrl: revision.linkUrl, contentLocale: revision.contentLocale, hasImage: revision.imageAssetId !== null },
      await this.context(businessId, post.id, policy), policy,
    );
    if (result.verdict === 'checking') throw new AppError('Screening could not be completed. Try again.', 503, 'SCREENING_UNAVAILABLE');
    const resultDigest = await sha256(screeningResultCanonical(result));
    const [inserted] = await this.db.insert(communityScreeningDecisions).values({
      businessId, revisionId: revision.id, contentDigest: revision.contentDigest, policyVersion: result.policyVersion,
      outcome: result.verdict, checks: result.checks, resultDigest, evaluatedBy: actorId,
    }).onConflictDoNothing().returning({ id: communityScreeningDecisions.id });
    let decisionId = inserted?.id;
    if (!decisionId) {
      const [existing] = await this.db.select({ id: communityScreeningDecisions.id }).from(communityScreeningDecisions)
        .where(and(eq(communityScreeningDecisions.revisionId, revision.id), eq(communityScreeningDecisions.contentDigest, revision.contentDigest), eq(communityScreeningDecisions.policyVersion, result.policyVersion), eq(communityScreeningDecisions.resultDigest, resultDigest)));
      decisionId = existing!.id;
    }
    return { ...result, decisionId, recorded: Boolean(inserted), contentDigest: revision.contentDigest };
  }
}
