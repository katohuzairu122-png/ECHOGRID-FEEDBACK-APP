import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  BUILTIN_PUBLICATION_PARAMETERS, computeEnforcementLevel, evaluatePublication, evaluateScreening, matchRiskTiers, publicationSnapshotCanonical,
  severityForReason, type EnforcementEvent, type EnforcementEventKind, type PublicationDecision, type PublicationFacts, type PublicationParameters,
} from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import {
  communityEnforcementActions, communityPublicationDecisions, networkPostRevisions, networkPosts, publicationPolicyBundles,
} from '../db/schema';
import { CommunityScreeningService } from './community-screening.service';
import { CommunityPostingTermsService } from './community-posting-terms.service';
import { readCommunityEntitlement } from './community-access';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Runner = Database | Tx;
type NetworkPostRow = typeof networkPosts.$inferSelect;
type NetworkRevisionRow = typeof networkPostRevisions.$inferSelect;

const riskRuleSchema = z.object({ id: z.enum(['RT-01', 'RT-02', 'RT-03', 'RT-04', 'RT-05', 'RT-06', 'RT-07', 'RT-08', 'RT-09']), patterns: z.array(z.string().min(1).max(300)).max(50) });
const parametersSchema = z.object({
  rulesVersion: z.string().min(1).max(80),
  directPer24h: z.number().int().min(0).max(100),
  directPer7d: z.number().int().min(0).max(1000),
  decisionValiditySeconds: z.number().int().min(10).max(900),
  riskTierRules: z.array(riskRuleSchema).max(20),
  coveredLocales: z.array(z.string().min(2).max(10)),
  termsAcknowledgementRequired: z.boolean(),
}).strict();

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export type ActiveBundle = { id: string; version: string; parameters: PublicationParameters };
export type DirectPublicationResult =
  | { kind: 'skipped' }
  | { kind: 'correction_required'; checkIds: string[] }
  | { kind: 'routed'; decisionId: string; reasons: string[] }
  | { kind: 'published'; decisionId: string };

/**
 * COMMUNITY-SCREEN-01E: the direct-publication path. Reads every fact from the database (nothing from the browser), evaluates the pure rule in
 * `@echo-grid-feedback/shared-types`, records an append-only decision with a facts snapshot (no post text) and, only for `publish_direct`, performs the
 * same state change an approver would. The database guard (migration 0160) independently refuses go-live unless that decision exists for this exact
 * revision digest inside its validity window. Any failure while deciding routes the post to human review; it never publishes.
 */
export class CommunityPublicationService {
  constructor(private readonly db: Runner, private readonly options: { enabled: boolean; dailyCap?: number | undefined; expiryDays?: number | undefined }) {}

  /** The active bundle, or null when there is none or its stored parameters do not validate (a corrupt bundle never authorises anything). */
  async activeBundle(): Promise<ActiveBundle | null> {
    const [row] = await this.db.select().from(publicationPolicyBundles).where(eq(publicationPolicyBundles.state, 'active')).limit(1);
    if (!row) return null;
    const parsed = parametersSchema.safeParse(row.parameters);
    if (!parsed.success || parsed.data.rulesVersion !== row.eligibilityRulesVersion) return null;
    try { for (const r of parsed.data.riskTierRules) for (const p of r.patterns) new RegExp(p, 'iu'); } catch { return null; }
    return { id: row.id, version: row.version, parameters: parsed.data };
  }

  /** The ledger of one business as pure events (voided and reinstatement rows included; the pure function resolves them). */
  async ledger(businessId: string): Promise<EnforcementEvent[]> {
    const rows = await this.db.select().from(communityEnforcementActions).where(eq(communityEnforcementActions.businessId, businessId));
    return rows.map((r) => ({ id: r.id, kind: r.kind as EnforcementEventKind, severity: r.severity as EnforcementEvent['severity'], occurredAt: r.occurredAt.toISOString(), voidsEventId: r.voidsActionId }));
  }

  /** Appends one ledger event inside the caller's transaction. Never updates a row; a reversal is a separate `voided` event. */
  async record(args: { businessId: string; kind: Exclude<EnforcementEventKind, 'voided'>; reasonCode: string | null; postId?: string | null; revisionId?: string | null; recordedBy: string }): Promise<string> {
    const severity = args.kind === 'reinstatement' ? 'S3' : severityForReason(args.reasonCode ?? '');
    const [row] = await this.db.insert(communityEnforcementActions).values({
      businessId: args.businessId, kind: args.kind, severity, reasonCode: args.reasonCode, postId: args.postId ?? null, revisionId: args.revisionId ?? null, recordedBy: args.recordedBy,
    }).returning({ id: communityEnforcementActions.id });
    return row!.id;
  }

  async void(args: { businessId: string; actionId: string; recordedBy: string }): Promise<void> {
    await this.db.insert(communityEnforcementActions).values({ businessId: args.businessId, kind: 'voided', severity: 'S3', voidsActionId: args.actionId, recordedBy: args.recordedBy });
  }

  /** Reads the verification state without assuming migration 0135 exists in every environment: a missing table or row reads as "not verified". */
  private async verification(businessId: string): Promise<PublicationFacts['verification']> {
    const exists = await this.db.execute(sql`select to_regclass('public.business_verifications') is not null as ok`);
    if (!(exists.rows as { ok: boolean }[])[0]?.ok) return 'not_verified';
    const res = await this.db.execute(sql`select state, (expires_at is not null and expires_at <= now()) as expired from business_verifications where business_id = ${businessId}::uuid`);
    const row = (res.rows as { state: string; expired: boolean }[])[0];
    if (!row || row.state !== 'verified') return 'not_verified';
    return row.expired ? 'expired' : 'verified';
  }

  private async directCounts(businessId: string): Promise<{ d24: number; d7: number }> {
    const res = await this.db.execute(sql`
      select count(*) filter (where r.decided_at > now() - interval '24 hours')::int as d24, count(*) filter (where r.decided_at > now() - interval '7 days')::int as d7
        from network_post_revisions r join network_posts p on p.id = r.post_id
       where p.business_id = ${businessId}::uuid and r.decision_basis = 'direct_publication' and r.decided_at > now() - interval '7 days'`);
    const row = (res.rows as { d24: number; d7: number }[])[0];
    return { d24: row?.d24 ?? 0, d7: row?.d7 ?? 0 };
  }

  /**
   * Called inside the submit transaction, after the revision is `submitted`. Returns `skipped` when the control is off (behaviour is then exactly
   * the pre-moderation path). Decision work runs in a savepoint: if anything fails, the post simply stays `submitted` for a human.
   */
  async attempt(args: { businessId: string; post: NetworkPostRow; revision: NetworkRevisionRow; actorId: string }): Promise<DirectPublicationResult> {
    if (!this.options.enabled) return { kind: 'skipped' };
    const tx = this.db as Tx;
    try {
      return await tx.transaction((sp) => new CommunityPublicationService(sp as unknown as Tx, this.options).decide(args));
    } catch {
      return { kind: 'routed', decisionId: '', reasons: ['facts_unknown'] };
    }
  }

  private async decide(args: { businessId: string; post: NetworkPostRow; revision: NetworkRevisionRow; actorId: string }): Promise<DirectPublicationResult> {
    const { businessId, post, revision } = args;
    const bundle = await this.activeBundle();
    const params = bundle?.parameters ?? BUILTIN_PUBLICATION_PARAMETERS;
    const screeningSvc = new CommunityScreeningService(this.db as Database, this.options.dailyCap, { profileRequired: params.requirePublishedProfile !== false });
    const policy = await screeningSvc.activePolicy();
    const ctx = await screeningSvc.context(businessId, post.id, policy);
    const screening = evaluateScreening({ body: revision.body, linkUrl: revision.linkUrl, contentLocale: revision.contentLocale, hasImage: revision.imageAssetId !== null }, ctx, policy);
    if (screening.verdict === 'correction_required') {
      return { kind: 'correction_required', checkIds: screening.checks.filter((c) => c.status === 'needs_correction').map((c) => c.id) };
    }
    const events = await this.ledger(businessId);
    const level = computeEnforcementLevel(events, new Date((await this.db.execute(sql`select now() as n`)).rows[0]!.n as string));
    const counts = await this.directCounts(businessId);
    const [prior] = await this.db.select({ id: networkPostRevisions.id }).from(networkPostRevisions)
      .where(and(eq(networkPostRevisions.postId, post.id), eq(networkPostRevisions.status, 'rejected'))).limit(1);
    const terms = params.termsAcknowledgementRequired ? await new CommunityPostingTermsService(this.db).hasAcknowledgedCurrent(businessId) : undefined;
    const facts: PublicationFacts = {
      controlOn: this.options.enabled, bundleActive: bundle !== null,
      businessActive: ctx.businessActive ?? null, profilePublished: ctx.profilePublished ?? null,
      entitled: params.requirePaidPlan === true ? await readCommunityEntitlement(this.db as Database, businessId) : undefined,
      verification: await this.verification(businessId),
      enforcementLevel: level.level, publishingSuspended: level.level >= 2,
      termsAcknowledged: terms, directLast24h: counts.d24, directLast7d: counts.d7,
      priorRejectionOnPost: Boolean(prior), hasImage: revision.imageAssetId !== null, contentLocale: revision.contentLocale,
      riskTiers: matchRiskTiers(`${revision.body}\n${revision.linkUrl ?? ''}`, params.riskTierRules),
      screening: { verdict: screening.verdict, policyVersion: screening.policyVersion },
    };
    const decision: PublicationDecision = evaluatePublication(facts, params);
    const snapshot = { ...decision.snapshot, ledgerEventsCounted: level.counted, bundleVersion: bundle?.version ?? null };
    const snapshotHash = await sha256(publicationSnapshotCanonical({ ...decision, snapshot }));
    const [inserted] = await this.db.insert(communityPublicationDecisions).values({
      businessId, revisionId: revision.id, contentDigest: revision.contentDigest, bundleId: decision.outcome === 'publish_direct' || bundle ? bundle?.id ?? null : null,
      outcome: decision.outcome, reasons: decision.reasons, snapshot, snapshotHash, decidedBy: args.actorId,
      expiresAt: sql`now() + make_interval(secs => ${params.decisionValiditySeconds})`,
    }).onConflictDoNothing().returning({ id: communityPublicationDecisions.id });
    if (!inserted) return { kind: 'routed', decisionId: '', reasons: ['facts_unknown'] };
    if (decision.outcome !== 'publish_direct') return { kind: 'routed', decisionId: inserted.id, reasons: decision.reasons };

    if (post.liveRevisionId) await this.db.update(networkPostRevisions).set({ status: 'superseded' }).where(eq(networkPostRevisions.id, post.liveRevisionId));
    await this.db.update(networkPostRevisions).set({ status: 'approved', decidedAt: sql`now()`, decidedBy: null, decisionBasis: 'direct_publication', publicationDecisionId: inserted.id })
      .where(eq(networkPostRevisions.id, revision.id));
    await this.db.update(networkPosts).set({
      state: post.state === 'archived' ? 'archived' : 'published', liveRevisionId: revision.id, publishedAt: sql`coalesce(${networkPosts.publishedAt}, now())`,
      expiresAt: sql`now() + make_interval(days => ${this.options.expiryDays ?? 30})`, stateChangedAt: sql`now()`, pinned: false,
    }).where(eq(networkPosts.id, post.id));
    return { kind: 'published', decisionId: inserted.id };
  }
}
