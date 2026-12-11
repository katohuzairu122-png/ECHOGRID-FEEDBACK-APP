import {
  APPEAL_DEADLINE_DAYS, appealReviewerRole, computeEnforcementLevel, evaluateScreening, REPORT_REASON_TO_POLICY, REPORTS_PER_CUSTOMER_PER_DAY, reportPriority,
  type AppealOutcome, type BusinessPostReportReason, type EnforcementEventKind, type NoticeKind,
} from '@echo-grid-feedback/shared-types';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  businessPostReports, communityAppealDecisions, communityAppeals, communityEnforcementActions, communityModerationNotices, networkPostRevisions, networkPosts,
} from '../db/schema';
import { NETWORK_REASON_CODES, type NetworkReasonCode } from '../db/schema/network-posts';
import { AppError } from '../lib/errors';
import { CommunityPublicationService } from './community-publication.service';
import { CommunityScreeningService } from './community-screening.service';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Runner = Database | Tx;

const notFound = () => new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
const isReason = (code: string): code is NetworkReasonCode => (NETWORK_REASON_CODES as readonly string[]).includes(code);

/**
 * COMMUNITY-SCREEN-01F/01G: reports, statements of reasons (notices) and appeals for BUSINESS Community posts. Built dormant: it is only reachable through
 * routes that sit behind the Community controls, and nothing here activates direct publication. Every write is one transaction; the database triggers of
 * migration 0161 enforce reviewer separation, tenant agreement, the appeal deadline and append-only history independently of this layer.
 * The reporter is never exposed to the author or in a notice. No post text is copied into any table.
 */
export class CommunityModerationService {
  constructor(private readonly db: Database) {}

  /* ------------------------------ ledger + notices (called by the existing moderation paths) ------------------------------ */

  /** Appends one enforcement event and its notice(s) in the caller's transaction. A level rise adds a `level_change` notice for the same event. */
  static async recordWithNotice(tx: Runner, args: {
    businessId: string; kind: Exclude<EnforcementEventKind, 'voided'>; reasonCode: string | null; postId?: string | null; revisionId?: string | null;
    recordedBy: string; noticeKind: Extract<NoticeKind, 'rejection' | 'post_removal'>; effectCode: string; automatedChecksContributed?: boolean;
  }): Promise<string> {
    const ledger = new CommunityPublicationService(tx as unknown as Database, { enabled: false });
    const before = computeEnforcementLevel(await ledger.ledger(args.businessId), new Date()).level;
    const actionId = await ledger.record(args);
    const after = computeEnforcementLevel(await ledger.ledger(args.businessId), new Date()).level;
    const deadline = sql`now() + make_interval(days => ${APPEAL_DEADLINE_DAYS})`;
    await tx.insert(communityModerationNotices).values({
      businessId: args.businessId, kind: args.noticeKind, actionId, postId: args.postId ?? null, reasonCode: args.reasonCode,
      automatedChecksContributed: args.automatedChecksContributed ?? false, effectCode: args.effectCode, appealDeadlineAt: deadline, createdBy: args.recordedBy,
    });
    if (after > before) {
      await tx.insert(communityModerationNotices).values({
        businessId: args.businessId, kind: 'level_change', actionId, postId: args.postId ?? null, reasonCode: args.reasonCode,
        effectCode: `level_${after}`, appealDeadlineAt: deadline, createdBy: args.recordedBy,
      });
    }
    return actionId;
  }

  /* ------------------------------------------------ reports (customer side) ------------------------------------------------ */

  /** A signed-in customer reports a visible business post. Always answers the same generic result for a duplicate; a post the customer cannot see is a 404. */
  async report(customerId: string, handle: string, reason: BusinessPostReportReason, note: string | null): Promise<{ received: true }> {
    return this.db.transaction(async (tx) => {
      const [post] = await tx.select().from(networkPosts).where(and(
        eq(networkPosts.handle, handle), eq(networkPosts.contentClass, 'business'), eq(networkPosts.state, 'published'), sql`${networkPosts.expiresAt} > now()`));
      if (!post || !post.businessId) throw notFound();
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(businessPostReports)
        .where(and(eq(businessPostReports.reporterCustomerId, customerId), sql`${businessPostReports.createdAt} > now() - interval '24 hours'`)) as [{ n: number }];
      if (n >= REPORTS_PER_CUSTOMER_PER_DAY) throw new AppError('You have sent many reports today. Try again tomorrow.', 429, 'REPORT_RATE_LIMITED');
      await tx.insert(businessPostReports).values({
        postId: post.id, businessId: post.businessId, reporterCustomerId: customerId, reasonCode: reason, priority: reportPriority(reason), note: note?.trim() || null,
      }).onConflictDoNothing();
      return { received: true as const };
    });
  }

  /* --------------------------------------------- triage (platform moderators) --------------------------------------------- */

  /** Open reports, urgent first then oldest, grouped per post. The reporter's identity and the post text are never returned. */
  async reportQueue(limit = 50) {
    const rows = await this.db.execute(sql`
      select r.post_id as "postId", p.handle as "postHandle", p.state as "postState",
             (select b.name from businesses b where b.id = r.business_id) as "businessName",
             min(case when r.priority = 'urgent' then 0 else 1 end) as urgency, count(*)::int as "reportCount",
             array_agg(distinct r.reason_code) as reasons, min(r.created_at) as "oldestAt",
             bool_or(r.hidden_pending_at is not null) as "hiddenPending"
        from business_post_reports r join network_posts p on p.id = r.post_id
       where r.status = 'open' group by r.post_id, p.handle, p.state, r.business_id
       order by urgency, min(r.created_at) limit ${Math.min(Math.max(limit, 1), 200)}`);
    return (rows.rows as Record<string, unknown>[]).map((r) => ({
      postHandle: r.postHandle as string, postState: r.postState as string, businessName: (r.businessName as string | null) ?? null, urgent: r.urgency === 0,
      reportCount: r.reportCount as number, reasons: r.reasons as string[], oldestAt: new Date(r.oldestAt as string).toISOString(), hiddenPending: r.hiddenPending as boolean,
    }));
  }

  /** Re-screens the live revision of the reported post with the CURRENT policy. Stateless: nothing is recorded and no state changes. */
  async rescreen(postHandle: string) {
    const [post] = await this.db.select().from(networkPosts).where(and(eq(networkPosts.handle, postHandle), eq(networkPosts.contentClass, 'business')));
    if (!post || !post.businessId || !post.liveRevisionId) throw notFound();
    const [rev] = await this.db.select().from(networkPostRevisions).where(eq(networkPostRevisions.id, post.liveRevisionId));
    if (!rev) throw notFound();
    const screening = new CommunityScreeningService(this.db);
    const policy = await screening.activePolicy();
    const result = evaluateScreening({ body: rev.body, linkUrl: rev.linkUrl, contentLocale: rev.contentLocale, hasImage: rev.imageAssetId !== null }, await screening.context(post.businessId, post.id, policy), policy);
    return { policyVersion: result.policyVersion, verdict: result.verdict, checks: result.checks.filter((c) => c.applicable && c.status !== 'passed').map((c) => ({ id: c.id, status: c.status, reasonCode: c.reasonCode ?? null })) };
  }

  /** Matrix row 8: hide a post whose open report is urgent. Suspends the post at once, records NO enforcement event, and leaves the decision to follow. */
  async hidePendingReview(postHandle: string, moderatorId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const post = await this.lockBusinessPost(tx, postHandle);
      const open = await tx.select().from(businessPostReports).where(and(eq(businessPostReports.postId, post.id), eq(businessPostReports.status, 'open'))).for('update');
      const urgent = open.filter((r) => r.priority === 'urgent');
      if (urgent.length === 0) throw new AppError('Only a post with an open urgent report can be hidden pending review.', 409, 'REPORT_NOT_URGENT');
      if (post.state !== 'published') throw new AppError('That action is not available for this post.', 409, 'NETWORK_STATE_CONFLICT');
      await tx.update(networkPosts).set({ state: 'suspended', stateChangedAt: sql`now()`, pinned: false }).where(eq(networkPosts.id, post.id));
      await tx.update(businessPostReports).set({ hiddenPendingAt: sql`now()`, hiddenPendingBy: moderatorId }).where(inArray(businessPostReports.id, urgent.map((r) => r.id)));
    });
  }

  /** Closes every open report on the post as dismissed. A post hidden pending review is restored (same live revision, same expiry). */
  async dismiss(postHandle: string, moderatorId: string): Promise<{ restored: boolean }> {
    return this.db.transaction(async (tx) => {
      const post = await this.lockBusinessPost(tx, postHandle);
      const open = await tx.select().from(businessPostReports).where(and(eq(businessPostReports.postId, post.id), eq(businessPostReports.status, 'open'))).for('update');
      if (open.length === 0) throw new AppError('There is no open report for this post.', 409, 'REPORT_NOT_OPEN');
      const hidden = open.some((r) => r.hiddenPendingAt !== null);
      let restored = false;
      if (hidden && post.state === 'suspended') {
        await tx.update(networkPosts).set({ state: 'published', stateChangedAt: sql`now()` }).where(eq(networkPosts.id, post.id));
        restored = true;
      }
      await tx.update(businessPostReports).set({ status: 'dismissed', resolvedAt: sql`now()`, resolvedBy: moderatorId }).where(inArray(businessPostReports.id, open.map((r) => r.id)));
      return { restored };
    });
  }

  /**
   * A confirmed breach: suspends the post if it is still live (or keeps it suspended if it was hidden pending review), appends the `post_removal` ledger event
   * and its notice(s), and closes every open report as actioned. The reason is a code-owned policy reason; a report reason of `other` needs one stated.
   */
  async confirm(postHandle: string, moderatorId: string, reasonCode: string | undefined): Promise<{ actionId: string }> {
    return this.db.transaction(async (tx) => {
      const post = await this.lockBusinessPost(tx, postHandle);
      const open = await tx.select().from(businessPostReports).where(and(eq(businessPostReports.postId, post.id), eq(businessPostReports.status, 'open'))).for('update');
      if (open.length === 0) throw new AppError('There is no open report for this post.', 409, 'REPORT_NOT_OPEN');
      const mapped = reasonCode ?? open.map((r) => REPORT_REASON_TO_POLICY[r.reasonCode as BusinessPostReportReason]).find((c): c is string => c !== null && c !== undefined);
      if (!mapped || !isReason(mapped)) throw new AppError('Choose a listed reason.', 422, 'NETWORK_REASON_INVALID');
      const hidden = open.some((r) => r.hiddenPendingAt !== null);
      if (post.state === 'published') {
        await tx.update(networkPosts).set({ state: 'suspended', stateChangedAt: sql`now()`, pinned: false }).where(eq(networkPosts.id, post.id));
      } else if (!(post.state === 'suspended' && hidden)) {
        throw new AppError('That action is not available for this post.', 409, 'NETWORK_STATE_CONFLICT');
      }
      const actionId = await CommunityModerationService.recordWithNotice(tx, {
        businessId: post.businessId!, kind: 'post_removal', reasonCode: mapped, postId: post.id, revisionId: post.liveRevisionId, recordedBy: moderatorId,
        noticeKind: 'post_removal', effectCode: 'post_removed_after_report',
      });
      await tx.update(businessPostReports).set({ status: 'actioned', resolvedAt: sql`now()`, resolvedBy: moderatorId }).where(inArray(businessPostReports.id, open.map((r) => r.id)));
      return { actionId };
    });
  }

  /* ------------------------------------------------ notices + appeals (business side) ------------------------------------------------ */

  async listNotices(businessId: string, limit = 50) {
    const rows = await this.db.execute(sql`
      select n.id, n.kind, n.reason_code as "reasonCode", n.effect_code as "effectCode", n.automated_checks_contributed as "automated",
             n.appeal_deadline_at as "deadline", n.created_at as "createdAt", (select p.handle from network_posts p where p.id = n.post_id) as "postHandle",
             exists (select 1 from community_appeals a where a.notice_id = n.id) as appealed,
             (select d.outcome from community_appeals a join community_appeal_decisions d on d.appeal_id = a.id where a.notice_id = n.id) as "appealOutcome"
        from community_moderation_notices n where n.business_id = ${businessId}::uuid order by n.created_at desc limit ${Math.min(Math.max(limit, 1), 200)}`);
    return (rows.rows as Record<string, unknown>[]).map((r) => ({
      id: r.id as string, kind: r.kind as string, reasonCode: (r.reasonCode as string | null) ?? null, effectCode: r.effectCode as string, automatedChecksContributed: r.automated as boolean,
      postHandle: (r.postHandle as string | null) ?? null, createdAt: new Date(r.createdAt as string).toISOString(),
      appealDeadlineAt: r.deadline ? new Date(r.deadline as string).toISOString() : null, appealed: r.appealed as boolean, appealOutcome: (r.appealOutcome as string | null) ?? null,
    }));
  }

  /** One appeal per notice. The deadline is judged on the database clock and again by a trigger. */
  async fileAppeal(businessId: string, userId: string, noticeId: string, statement: string): Promise<{ appealId: string }> {
    const text = statement.trim();
    if (text.length < 1 || text.length > 1000) throw new AppError('Write a short statement (up to 1000 characters).', 422, 'APPEAL_STATEMENT_INVALID');
    return this.db.transaction(async (tx) => {
      const [notice] = await tx.select().from(communityModerationNotices)
        .where(and(eq(communityModerationNotices.id, noticeId), eq(communityModerationNotices.businessId, businessId)));
      if (!notice) throw notFound();
      if (!notice.actionId || !notice.appealDeadlineAt) throw new AppError('This decision cannot be appealed.', 409, 'APPEAL_NOT_ALLOWED');
      const [{ late }] = await tx.select({ late: sql<boolean>`now() > ${communityModerationNotices.appealDeadlineAt}` }).from(communityModerationNotices)
        .where(eq(communityModerationNotices.id, noticeId)) as [{ late: boolean }];
      if (late) throw new AppError('The appeal period for this decision has ended.', 409, 'APPEAL_DEADLINE_PASSED');
      const [row] = await tx.insert(communityAppeals).values({ businessId, noticeId, actionId: notice.actionId, filedBy: userId, statement: text })
        .onConflictDoNothing().returning({ id: communityAppeals.id });
      if (!row) throw new AppError('This decision has already been appealed.', 409, 'APPEAL_ALREADY_FILED');
      return { appealId: row.id };
    });
  }

  /* ------------------------------------------------ appeal review (platform) ------------------------------------------------ */

  /** Open appeals, oldest first, with the reviewer role each needs. No post text and no reporter data. */
  async appealQueue(limit = 50) {
    const rows = await this.db.select({
      id: communityAppeals.id, filedAt: communityAppeals.filedAt, statement: communityAppeals.statement, businessId: communityAppeals.businessId,
      kind: communityEnforcementActions.kind, severity: communityEnforcementActions.severity, reasonCode: communityEnforcementActions.reasonCode,
      postHandle: sql<string | null>`(select p.handle from network_posts p where p.id = ${communityEnforcementActions.postId})`,
      businessName: sql<string | null>`(select b.name from businesses b where b.id = ${communityAppeals.businessId})`,
    }).from(communityAppeals).innerJoin(communityEnforcementActions, eq(communityEnforcementActions.id, communityAppeals.actionId))
      .leftJoin(communityAppealDecisions, eq(communityAppealDecisions.appealId, communityAppeals.id)).where(isNull(communityAppealDecisions.id))
      .orderBy(asc(communityAppeals.filedAt)).limit(Math.min(Math.max(limit, 1), 200));
    const ledger = new CommunityPublicationService(this.db, { enabled: false });
    return Promise.all(rows.map(async (r) => {
      const level = computeEnforcementLevel(await ledger.ledger(r.businessId), new Date()).level;
      return {
        id: r.id, filedAt: r.filedAt.toISOString(), statement: r.statement, businessName: r.businessName, postHandle: r.postHandle, decisionKind: r.kind, severity: r.severity, reasonCode: r.reasonCode,
        requiredReviewer: appealReviewerRole(r.severity as 'S1' | 'S2' | 'S3', level),
      };
    }));
  }

  /**
   * Decides one appeal. Reviewer separation is enforced by a trigger on the decision insert (so a conflict aborts everything). Effects, deterministic and in one
   * transaction: `overturned` voids the event (never deletes it) and restores a removed post only if it is still inside its expiry and a fresh screening under
   * the current policy is clean; `modified` voids it and records a replacement event with the new reason; `upheld` changes nothing. The business is always told.
   */
  async decideAppeal(appealId: string, reviewerId: string, isAdministrator: boolean, input: { outcome: AppealOutcome; reason: string; replacementReasonCode?: string | undefined }): Promise<{ restoredPost: boolean }> {
    const reason = input.reason.trim();
    if (reason.length < 1 || reason.length > 1000) throw new AppError('Write the reason for the decision.', 422, 'APPEAL_REASON_INVALID');
    if (input.outcome === 'modified' && !(input.replacementReasonCode && isReason(input.replacementReasonCode))) throw new AppError('Choose the replacement reason.', 422, 'NETWORK_REASON_INVALID');
    if (input.outcome !== 'modified' && input.replacementReasonCode) throw new AppError('A replacement reason applies only to a modified decision.', 422, 'NETWORK_REASON_INVALID');
    return this.db.transaction(async (tx) => {
      const [appeal] = await tx.select().from(communityAppeals).where(eq(communityAppeals.id, appealId));
      if (!appeal) throw notFound();
      const [action] = await tx.select().from(communityEnforcementActions).where(eq(communityEnforcementActions.id, appeal.actionId));
      const ledger = new CommunityPublicationService(tx as unknown as Database, { enabled: false });
      const level = computeEnforcementLevel(await ledger.ledger(appeal.businessId), new Date()).level;
      if (appealReviewerRole(action!.severity as 'S1' | 'S2' | 'S3', level) === 'administrator' && !isAdministrator) {
        throw new AppError('This appeal needs a platform administrator.', 403, 'APPEAL_ADMIN_REQUIRED');
      }
      const [existing] = await tx.select({ id: communityAppealDecisions.id }).from(communityAppealDecisions).where(eq(communityAppealDecisions.appealId, appealId));
      if (existing) throw new AppError('This appeal was already decided.', 409, 'APPEAL_ALREADY_DECIDED');
      try {
        await tx.insert(communityAppealDecisions).values({ appealId, outcome: input.outcome, reviewerId, reason, replacementReasonCode: input.replacementReasonCode ?? null });
      } catch (error) {
        if (/reviewer cannot be/i.test(String((error as { message?: string }).message ?? error) + String((error as { cause?: { message?: string } }).cause?.message ?? ''))) {
          throw new AppError('You cannot review this appeal.', 403, 'APPEAL_REVIEWER_CONFLICT');
        }
        throw error;
      }
      let restoredPost = false;
      let effectCode = 'appeal_upheld';
      if (input.outcome !== 'upheld') {
        await ledger.void({ businessId: appeal.businessId, actionId: action!.id, recordedBy: reviewerId });
        effectCode = input.outcome === 'overturned' ? 'appeal_overturned' : 'appeal_modified';
      }
      if (input.outcome === 'overturned' && action!.kind === 'post_removal' && action!.postId) restoredPost = await this.restoreIfClean(tx, action!);
      if (restoredPost) effectCode = 'appeal_overturned_post_restored';
      await tx.insert(communityModerationNotices).values({
        businessId: appeal.businessId, kind: 'appeal_outcome', actionId: null, postId: action!.postId, reasonCode: action!.reasonCode, effectCode, createdBy: reviewerId,
      });
      if (input.outcome === 'modified') {
        const replacementId = await ledger.record({
          businessId: appeal.businessId, kind: action!.kind as Exclude<EnforcementEventKind, 'voided'>, reasonCode: input.replacementReasonCode!, postId: action!.postId, revisionId: action!.revisionId, recordedBy: reviewerId,
        });
        // The replacement is a NEW decision, so it carries its own notice and can be appealed once more (matrix §7).
        await tx.insert(communityModerationNotices).values({
          businessId: appeal.businessId, kind: action!.kind === 'post_removal' ? 'post_removal' : 'rejection', actionId: replacementId, postId: action!.postId,
          reasonCode: input.replacementReasonCode!, effectCode: 'severity_modified', appealDeadlineAt: sql`now() + make_interval(days => ${APPEAL_DEADLINE_DAYS})`, createdBy: reviewerId,
        });
      }
      return { restoredPost };
    });
  }

  /* ------------------------------------------------ internals ------------------------------------------------ */

  private async lockBusinessPost(tx: Tx, handle: string) {
    const [post] = await tx.select().from(networkPosts).where(and(eq(networkPosts.handle, handle), eq(networkPosts.contentClass, 'business'))).for('update');
    if (!post || !post.businessId) throw notFound();
    return post;
  }

  /** Restores a removed post only if it is suspended on the contested revision, inside its expiry, and a fresh screening under the current policy is clean. */
  private async restoreIfClean(tx: Tx, action: typeof communityEnforcementActions.$inferSelect): Promise<boolean> {
    const [post] = await tx.select().from(networkPosts).where(eq(networkPosts.id, action.postId!)).for('update');
    if (!post || !post.businessId || post.state !== 'suspended' || !post.liveRevisionId || post.liveRevisionId !== action.revisionId) return false;
    const [{ live }] = await tx.select({ live: sql<boolean>`${networkPosts.expiresAt} > now()` }).from(networkPosts).where(eq(networkPosts.id, post.id)) as [{ live: boolean }];
    if (!live) return false;
    const [rev] = await tx.select().from(networkPostRevisions).where(eq(networkPostRevisions.id, post.liveRevisionId));
    if (!rev) return false;
    const screening = new CommunityScreeningService(tx as unknown as Database);
    const policy = await screening.activePolicy();
    const result = evaluateScreening({ body: rev.body, linkUrl: rev.linkUrl, contentLocale: rev.contentLocale, hasImage: rev.imageAssetId !== null }, await screening.context(post.businessId, post.id, policy), policy);
    if (result.verdict !== 'eligible') return false;
    await tx.update(networkPosts).set({ state: 'published', stateChangedAt: sql`now()` }).where(eq(networkPosts.id, post.id));
    return true;
  }
}
