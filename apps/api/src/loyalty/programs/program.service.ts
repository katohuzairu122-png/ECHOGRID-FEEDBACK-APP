import { createHash } from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  allowedRewardTypes,
  STARTER_COST_ACCEPTANCE_VERSION,
  TRANSITION_KEY_PATTERN,
  assessTransition,
  canonicalTransitionImpact,
  familyOfProgramme,
  isProgramAvailable,
  transitionEligibility,
  programRegistry,
  programRewardIds,
  validateProgramConfig,
  type LoyaltyProgramStatus,
  type LoyaltyProgramType,
  type ProgramConfigIssue,
  type TransitionAssessment,
  type TransitionEligibilityReason,
  type TransitionImpact,
} from '@echo-grid-feedback/shared-types';
import type { Database, Db } from '../../db/client';
import {
  businesses,
  loyaltyProgramEvents,
  loyaltyProgramProgress,
  loyaltyProgramSetup,
  loyaltyProgramVersions,
  loyaltyPrograms,
  loyaltyStarterDrafts,
  roles,
  userBusinessRoles,
} from '../../db/schema';
import { AppError } from '../../lib/errors';
import { loadRewardsForValidation } from './progress.service';
import { instantiateTemplate } from '../templates/programme-templates';
import { StaffMfaService, TRANSITION_MFA_ACTION } from '../../staff-mfa/staff-mfa.service';
import { LiabilityMismatchError, readLiabilityTotals, readTransitionImpact, reconcileLiabilities } from './transition-impact';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Tx;

export type LoyaltyProgramRow = typeof loyaltyPrograms.$inferSelect;

/** What the earning engine should use for a business right now. */
export type ResolvedProgramme =
  | { kind: 'programme'; programId: string; version: number; type: LoyaltyProgramType; config: Record<string, unknown>; legacy: boolean }
  /** A business that predates programmes and has no programme row at all: it earns under its loyalty_settings, exactly as before. */
  | { kind: 'implicit_legacy' }
  /** A business that chose Configure Later, or paused every programme: it earns nothing from purchases or check-ins until one is active. */
  | { kind: 'none' };

export interface TransitionPreview {
  impact: TransitionImpact;
  impactDigest: string;
  eligibility: TransitionEligibilityReason[];
  assessment: TransitionAssessment;
  acknowledgementRequired: true;
  executable: boolean;
}

export interface ProgrammeView extends LoyaltyProgramRow {
  config: Record<string, unknown>;
}

const OWNER_ROLE_NAME = 'Owner';

/** Resolves the active primary programme for a business. Server-side only: no caller (cashier or customer) can influence the result. */
export async function resolveActiveProgramme(db: Executor, businessId: string): Promise<ResolvedProgramme> {
  const [active] = await db
    .select({
      programId: loyaltyPrograms.id,
      version: loyaltyPrograms.currentVersion,
      type: loyaltyPrograms.type,
      legacy: loyaltyPrograms.legacy,
      config: loyaltyProgramVersions.config,
    })
    .from(loyaltyPrograms)
    .innerJoin(
      loyaltyProgramVersions,
      and(eq(loyaltyProgramVersions.programId, loyaltyPrograms.id), eq(loyaltyProgramVersions.version, loyaltyPrograms.currentVersion)),
    )
    .where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active')))
    .limit(1);
  if (active) return { kind: 'programme', ...active };
  const [anyProgramme] = await db.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(eq(loyaltyPrograms.businessId, businessId)).limit(1);
  const [setup] = await db.select({ state: loyaltyProgramSetup.state }).from(loyaltyProgramSetup).where(eq(loyaltyProgramSetup.businessId, businessId)).limit(1);
  return anyProgramme || setup ? { kind: 'none' } : { kind: 'implicit_legacy' };
}

export class LoyaltyProgramService {
  constructor(private readonly db: Db) {}

  /** The eight programme cards: availability comes from the canonical registry, never from the client. */
  registry() {
    return programRegistry();
  }

  async list(businessId: string): Promise<ProgrammeView[]> {
    const rows = await this.db
      .select({ program: loyaltyPrograms, config: loyaltyProgramVersions.config })
      .from(loyaltyPrograms)
      .innerJoin(
        loyaltyProgramVersions,
        and(eq(loyaltyProgramVersions.programId, loyaltyPrograms.id), eq(loyaltyProgramVersions.version, loyaltyPrograms.currentVersion)),
      )
      .where(eq(loyaltyPrograms.businessId, businessId))
      .orderBy(desc(loyaltyPrograms.createdAt));
    return rows.map((r) => ({ ...r.program, config: r.config }));
  }

  async get(businessId: string, programId: string): Promise<ProgrammeView> {
    const found = (await this.list(businessId)).find((p) => p.id === programId);
    if (!found) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
    return found;
  }

  async history(businessId: string, programId: string) {
    await this.get(businessId, programId);
    const events = await this.db
      .select()
      .from(loyaltyProgramEvents)
      .where(and(eq(loyaltyProgramEvents.businessId, businessId), eq(loyaltyProgramEvents.programId, programId)))
      .orderBy(asc(loyaltyProgramEvents.createdAt));
    const versions = await this.db
      .select()
      .from(loyaltyProgramVersions)
      .where(and(eq(loyaltyProgramVersions.businessId, businessId), eq(loyaltyProgramVersions.programId, programId)))
      .orderBy(asc(loyaltyProgramVersions.version));
    return { events, versions };
  }

  /** Creates a draft programme with configuration version 1. Only an AVAILABLE type with a valid configuration is accepted. */
  async createDraft(businessId: string, actorUserId: string, input: { type: string; config: unknown }): Promise<ProgrammeView> {
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      const currency = await this.currencyOf(tx, businessId);
      const checked = this.requireValidConfig(input.type, input.config, currency);
      await this.requireValidReferences(tx, businessId, input.type, checked);
      const [program] = await tx
        .insert(loyaltyPrograms)
        .values({ businessId, type: input.type as LoyaltyProgramType, status: 'draft', currentVersion: 1, createdBy: actorUserId })
        .returning();
      if (!program) throw new Error('Insert returned no row');
      await this.insertVersion(tx, program, 1, checked, actorUserId);
      await this.recordEvent(tx, program, { eventType: 'created', toStatus: 'draft', version: 1, actorUserId });
      return { ...program, config: checked };
    });
  }

  /**
   * CONT-02: creates a draft programme from a template. The template only builds a candidate configuration; the draft goes through the same
   * createDraft path (full validation, reference checks, version 1, event) as any other programme, so a template can never bypass a rule.
   */
  async createDraftFromTemplate(businessId: string, actorUserId: string, templateId: string, input: Record<string, unknown>): Promise<ProgrammeView> {
    const currency = await this.currencyOf(this.db, businessId);
    const built = instantiateTemplate(templateId, input, { currency });
    if (!built.ok) throw new ProgramConfigError(built.errors);
    return this.createDraft(businessId, actorUserId, { type: built.programType, config: built.config });
  }

  /** Saves a configuration as a NEW immutable version. A validated programme returns to draft; an active one keeps running, with the new
   * version applying to future events only. Retired and inactive programmes cannot be edited. */
  async saveConfig(businessId: string, actorUserId: string, programId: string, config: unknown): Promise<ProgrammeView> {
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      const program = await this.lockProgram(tx, businessId, programId);
      if (!['draft', 'validated', 'active'].includes(program.status)) {
        throw new AppError('Only a draft, validated or active programme can be edited.', 409, 'PROGRAM_NOT_EDITABLE');
      }
      const currency = await this.currencyOf(tx, businessId);
      const checked = this.requireValidConfig(program.type, config, currency);
      await this.requireValidReferences(tx, businessId, program.type, checked);
      const version = program.currentVersion + 1;
      await this.insertVersion(tx, program, version, checked, actorUserId);
      const nextStatus: LoyaltyProgramStatus = program.status === 'active' ? 'active' : 'draft';
      const [updated] = await tx
        .update(loyaltyPrograms)
        .set({ currentVersion: version, status: nextStatus, updatedAt: new Date() })
        .where(eq(loyaltyPrograms.id, program.id))
        .returning();
      if (!updated) throw new Error('Update returned no row');
      await this.recordEvent(tx, updated, { eventType: 'version_created', fromStatus: program.status, toStatus: nextStatus, version, actorUserId });
      return { ...updated, config: checked };
    });
  }

  /** draft -> validated: the server re-checks the stored configuration; nothing is trusted from the screen. */
  async validate(businessId: string, actorUserId: string, programId: string): Promise<ProgrammeView> {
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      const program = await this.lockProgram(tx, businessId, programId);
      if (program.status !== 'draft') throw new AppError('Only a draft programme can be validated.', 409, 'PROGRAM_NOT_VALIDATABLE');
      const config = await this.currentConfig(tx, program);
      const currency = await this.currencyOf(tx, businessId);
      await this.requireValidReferences(tx, businessId, program.type, this.requireValidConfig(program.type, config, currency));
      const [updated] = await tx.update(loyaltyPrograms).set({ status: 'validated', updatedAt: new Date() }).where(eq(loyaltyPrograms.id, program.id)).returning();
      if (!updated) throw new Error('Update returned no row');
      await this.recordEvent(tx, updated, { eventType: 'validated', fromStatus: 'draft', toStatus: 'validated', version: updated.currentVersion, actorUserId });
      return { ...updated, config };
    });
  }

  /**
   * Activates a validated (or paused) programme, switching away from the currently active one in the SAME transaction. Only the business
   * Owner may do this. Balances, ledger rows, rewards, tiers and the previous programme's history are untouched; the previous programme's
   * progress is frozen, never converted. If anything fails the whole transaction rolls back and the previous programme stays active.
   */
  async activate(businessId: string, actorUserId: string, programId: string, options: { starterCostAcceptance?: typeof STARTER_COST_ACCEPTANCE_VERSION; transitionsEnabled?: boolean } = {}): Promise<{ activated: ProgrammeView; previous: LoyaltyProgramRow | null }> {
    const { transitionsEnabled, ...rest } = options;
    return this.db.transaction(async (tx) => {
      if (transitionsEnabled) {
        // D12-TRANSITION-FINAL-R02: once the transition runtime is open it is the ONLY way to replace the active programme (it carries the second factor); the plain activation may only start a programme when none is active.
        await this.lockBusiness(tx, businessId);
        const [current] = await tx.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active'))).limit(1);
        if (current && current.id !== programId) throw new AppError('Use the programme replacement flow to change the active programme.', 409, 'PROGRAM_TRANSITION_REQUIRED');
      }
      return this.activateWithin(tx, businessId, actorUserId, programId, rest, {});
    });
  }

  /** The activation body, runnable inside a caller's transaction (the business lock is re-entrant within one transaction). `extraMetadata` is merged into the audit event. */
  private async activateWithin(tx: Tx, businessId: string, actorUserId: string, programId: string, options: { starterCostAcceptance?: typeof STARTER_COST_ACCEPTANCE_VERSION }, extraMetadata: Record<string, unknown>): Promise<{ activated: ProgrammeView; previous: LoyaltyProgramRow | null }> {
    {
      await this.lockBusiness(tx, businessId);
      await this.requireOwner(tx, actorUserId, businessId);
      const target = await this.lockProgram(tx, businessId, programId);
      if (!['validated', 'inactive'].includes(target.status)) {
        throw new AppError('Only a validated or paused programme can be activated.', 409, 'PROGRAM_NOT_ACTIVATABLE');
      }
      if (!isProgramAvailable(target.type)) {
        throw new AppError('This programme is not available for activation.', 422, 'PROGRAM_UNAVAILABLE');
      }
      // A paired Starter must pass the Starter endpoint's cost-acceptance gate
      // on its FIRST activation. A previously completed setup can use normal
      // programme lifecycle operations. The option is internal, never a route input.
      const [starterDraft] = await tx.select({ completedAt: loyaltyStarterDrafts.completedAt })
        .from(loyaltyStarterDrafts).where(and(eq(loyaltyStarterDrafts.businessId, businessId), eq(loyaltyStarterDrafts.programId, target.id))).limit(1);
      const acceptingStarter = options.starterCostAcceptance === STARTER_COST_ACCEPTANCE_VERSION;
      if (acceptingStarter && (!starterDraft || starterDraft.completedAt)) throw new AppError('No open Starter draft is bound to this programme.', 409, 'STARTER_DRAFT_PAIR_REQUIRED');
      if (starterDraft && !starterDraft.completedAt && !acceptingStarter) throw new AppError('Accept the cost terms on the Starter Loyalty screen.', 422, 'STARTER_COST_ACCEPTANCE_REQUIRED');
      const config = await this.currentConfig(tx, target);
      await this.requireValidReferences(tx, businessId, target.type, this.requireValidConfig(target.type, config, await this.currencyOf(tx, businessId)));

      const now = new Date();
      const [current] = await tx
        .select()
        .from(loyaltyPrograms)
        .where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active')))
        .for('update');
      let previous: LoyaltyProgramRow | null = null;
      if (current && acceptingStarter) throw new AppError('Another loyalty programme is already active. Use the programme screen to switch.', 409, 'STARTER_PROGRAMME_ALREADY_ACTIVE');
      if (current) {
        const [paused] = await tx
          .update(loyaltyPrograms)
          .set({ status: 'inactive', deactivatedAt: now, updatedAt: now })
          .where(eq(loyaltyPrograms.id, current.id))
          .returning();
        if (!paused) throw new Error('Update returned no row');
        previous = paused;
        await tx.update(loyaltyProgramProgress).set({ frozenAt: now, updatedAt: now }).where(and(eq(loyaltyProgramProgress.programId, current.id), sql`${loyaltyProgramProgress.frozenAt} IS NULL`));
        await this.recordEvent(tx, paused, { eventType: 'switched_from', fromStatus: 'active', toStatus: 'inactive', version: paused.currentVersion, actorUserId, metadata: { replacedBy: target.id } });
      }
      const [activated] = await tx
        .update(loyaltyPrograms)
        .set({ status: 'active', activatedBy: actorUserId, activatedAt: now, deactivatedAt: null, updatedAt: now })
        .where(eq(loyaltyPrograms.id, target.id))
        .returning();
      if (!activated) throw new Error('Update returned no row');
      await tx.update(loyaltyProgramProgress).set({ frozenAt: null, updatedAt: now }).where(eq(loyaltyProgramProgress.programId, target.id));
      await this.recordEvent(tx, activated, {
        eventType: previous ? 'switched_to' : 'activated',
        fromStatus: target.status,
        toStatus: 'active',
        version: activated.currentVersion,
        actorUserId,
        metadata: { ...(previous ? { replaced: previous.id } : {}), ...(acceptingStarter ? { starterCostAcceptance: STARTER_COST_ACCEPTANCE_VERSION } : {}), ...extraMetadata },
      });
      await tx
        .insert(loyaltyProgramSetup)
        .values({ businessId, state: 'configured' })
        .onConflictDoUpdate({ target: loyaltyProgramSetup.businessId, set: { state: 'configured', updatedAt: now } });
      return { activated: { ...activated, config }, previous };
    }
  }

  /**
   * D12-MASTER-R02 (R03): Owner-only, read-only preview of replacing the active programme with `targetProgramId`: eligibility, what is preserved, and a digest that
   * binds the preview to the exact state shown. Nothing is changed and no conversion is ever proposed.
   */
  /** Transition audit history: every executed transition (events carrying a transition key), newest first. Business-scoped; carries no secret and no member data. */
  async transitionHistory(businessId: string, limit = 50): Promise<{ id: string; programmeId: string; at: string; actorUserId: string | null; version: number | null; impactDigest: string | null; outstandingPoints: number | null; availableEntitlements: number | null; unconfirmedRedemptions: number | null }[]> {
    const rows = await this.db.select().from(loyaltyProgramEvents)
      .where(and(eq(loyaltyProgramEvents.businessId, businessId), eq(loyaltyProgramEvents.eventType, 'switched_to'), sql`${loyaltyProgramEvents.metadata} ? 'transitionKey'`))
      .orderBy(desc(loyaltyProgramEvents.createdAt)).limit(limit);
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    return rows.map((r) => ({
      id: r.id, programmeId: r.programId, at: r.createdAt.toISOString(), actorUserId: r.actorUserId, version: r.version,
      impactDigest: typeof r.metadata.impactDigest === 'string' ? r.metadata.impactDigest : null,
      outstandingPoints: num(r.metadata.outstandingPoints), availableEntitlements: num(r.metadata.availableEntitlements), unconfirmedRedemptions: num(r.metadata.unconfirmedRedemptions),
    }));
  }

  /** Owner-only gate for the transition step-up, so a manager cannot even obtain a proof. Same policy as every transition operation. */
  async assertOwner(businessId: string, actorUserId: string): Promise<void> {
    await this.db.transaction(async (tx) => { await this.requireOwner(tx, actorUserId, businessId); });
  }

  async previewTransition(businessId: string, actorUserId: string, targetProgramId: string): Promise<TransitionPreview> {
    return this.db.transaction(async (tx) => {
      await this.requireOwner(tx, actorUserId, businessId);
      const read = await readTransitionImpact(tx, businessId, targetProgramId);
      if (!read.target || !read.impact) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
      return this.buildTransitionPreview(read.current, read.target, read.impact);
    });
  }

  private async buildTransitionPreview(current: LoyaltyProgramRow | null, target: LoyaltyProgramRow, impact: TransitionImpact): Promise<TransitionPreview> {
    const eligibilityReasons = transitionEligibility({ hasActive: current !== null, targetIsActive: target.status === 'active', targetStatus: target.status, targetAvailable: isProgramAvailable(target.type) });
    const toFamily = familyOfProgramme(target.type);
    // The acknowledgement is a separate, mandatory input of execution; the preview shows the substantive blockers only.
    const assessment = assessTransition({ fromFamily: current ? familyOfProgramme(current.type) : toFamily, toFamily, sameProgramme: current?.id === target.id, outstandingPoints: impact.outstandingPoints, activeRewards: impact.availableEntitlements + impact.unconfirmedRedemptions, ownerAcknowledged: true });
    return { impact, impactDigest: createHash('sha256').update(canonicalTransitionImpact(impact)).digest('hex'), eligibility: eligibilityReasons, assessment, acknowledgementRequired: true, executable: eligibilityReasons.length === 0 && assessment.allowed };
  }

  /**
   * D12-MASTER-R02 (R03): the executable transition. One transaction under the business lock: Owner check, idempotent replay, eligibility, impact recomputed and compared
   * with the previewed digest, the transition assessment, then the ordinary activation (which freezes the old programme's progress, never converts it) with the transition key in the audit
   * event. Any failure rolls the whole transaction back and the previous programme stays active. A cross-family switch with outstanding obligations is refused: no conversion policy is authorised.
   */
  async executeTransition(businessId: string, actorUserId: string, input: { targetProgramId: string; idempotencyKey: string; ownerAcknowledged: boolean; impactDigest: string }, mfa: { service: StaffMfaService; proofId: string | undefined }): Promise<{ replayed: boolean; activated: ProgrammeView; previous: LoyaltyProgramRow | null; preview: TransitionPreview | null; reconciliation: { pointsBefore: number; pointsAfter: number; concurrentPointsDelta: number; entitlementRows: number } | null }> {
    if (!TRANSITION_KEY_PATTERN.test(input.idempotencyKey)) throw new AppError('The idempotency key is not valid.', 422, 'TRANSITION_KEY_INVALID');
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      await this.requireOwner(tx, actorUserId, businessId);
      const [prior] = await tx
        .select({ programId: loyaltyProgramEvents.programId })
        .from(loyaltyProgramEvents)
        .where(and(eq(loyaltyProgramEvents.businessId, businessId), eq(loyaltyProgramEvents.eventType, 'switched_to'), sql`${loyaltyProgramEvents.metadata}->>'transitionKey' = ${input.idempotencyKey}`))
        .limit(1);
      if (prior) {
        if (prior.programId !== input.targetProgramId) throw new AppError('That idempotency key was already used for a different transition.', 409, 'TRANSITION_KEY_REUSED');
        const programme = await this.lockProgram(tx, businessId, prior.programId);
        return { replayed: true, activated: { ...programme, config: await this.currentConfig(tx, programme) }, previous: null, preview: null, reconciliation: null };
      }
      if (input.ownerAcknowledged !== true) throw new AppError('The Owner must explicitly acknowledge the transition.', 422, 'OWNER_ACKNOWLEDGEMENT_REQUIRED');
      const read = await readTransitionImpact(tx, businessId, input.targetProgramId);
      if (!read.target || !read.impact) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
      const preview = await this.buildTransitionPreview(read.current, read.target, read.impact);
      if (preview.eligibility.length > 0) throw new AppError('This programme cannot take part in a transition.', 422, 'TRANSITION_NOT_ELIGIBLE', { reasons: preview.eligibility });
      if (preview.impactDigest !== input.impactDigest) throw new AppError('The programme or its balances changed since the preview. Review the new preview.', 409, 'TRANSITION_IMPACT_CHANGED');
      if (!preview.assessment.allowed) throw new AppError('This transition is blocked.', 422, 'TRANSITION_BLOCKED', { blockers: preview.assessment.blockers });
      // Second factor: the proof is bound to this user, business, action and the exact previewed digest, and is spent inside THIS transaction (a rollback leaves it unspent).
      await mfa.service.consumeProof(tx, mfa.proofId, actorUserId, businessId, TRANSITION_MFA_ACTION, preview.impactDigest);
      const liabilitiesBefore = await readLiabilityTotals(tx, businessId);
      const result = await this.activateWithin(tx, businessId, actorUserId, input.targetProgramId, {}, { transitionKey: input.idempotencyKey, impactDigest: preview.impactDigest, outstandingPoints: preview.impact.outstandingPoints, availableEntitlements: preview.impact.availableEntitlements, unconfirmedRedemptions: preview.impact.unconfirmedRedemptions });
      let reconciled;
      try { reconciled = await reconcileLiabilities(tx, businessId, liabilitiesBefore); } catch (error) {
        if (error instanceof LiabilityMismatchError) throw new AppError('The transition changed a balance or an entitlement and was rolled back.', 500, 'TRANSITION_LIABILITY_MISMATCH');
        throw error;
      }
      return { replayed: false, ...result, preview, reconciliation: { pointsBefore: reconciled.before.points, pointsAfter: reconciled.after.points, concurrentPointsDelta: reconciled.concurrentPointsDelta, entitlementRows: reconciled.after.entitlementRows } };
    });
  }

  /** Pauses the active programme (Owner only): the business then earns nothing until another is activated. History and balances remain. */
  async deactivate(businessId: string, actorUserId: string, programId: string): Promise<ProgrammeView> {
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      await this.requireOwner(tx, actorUserId, businessId);
      const program = await this.lockProgram(tx, businessId, programId);
      if (program.status !== 'active') throw new AppError('Only the active programme can be paused.', 409, 'PROGRAM_NOT_ACTIVE');
      const now = new Date();
      const [updated] = await tx.update(loyaltyPrograms).set({ status: 'inactive', deactivatedAt: now, updatedAt: now }).where(eq(loyaltyPrograms.id, program.id)).returning();
      if (!updated) throw new Error('Update returned no row');
      await tx.update(loyaltyProgramProgress).set({ frozenAt: now, updatedAt: now }).where(and(eq(loyaltyProgramProgress.programId, program.id), sql`${loyaltyProgramProgress.frozenAt} IS NULL`));
      await this.recordEvent(tx, updated, { eventType: 'deactivated', fromStatus: 'active', toStatus: 'inactive', version: updated.currentVersion, actorUserId });
      return { ...updated, config: await this.currentConfig(tx, updated) };
    });
  }

  /** Retires a programme for good (never reused). The active programme must be paused first. */
  async retire(businessId: string, actorUserId: string, programId: string): Promise<ProgrammeView> {
    return this.db.transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      await this.requireOwner(tx, actorUserId, businessId);
      const program = await this.lockProgram(tx, businessId, programId);
      if (program.status === 'active') throw new AppError('Pause the active programme before retiring it.', 409, 'PROGRAM_STILL_ACTIVE');
      if (program.status === 'retired') throw new AppError('The programme is already retired.', 409, 'PROGRAM_NOT_RETIRABLE');
      const now = new Date();
      const [updated] = await tx.update(loyaltyPrograms).set({ status: 'retired', retiredAt: now, updatedAt: now }).where(eq(loyaltyPrograms.id, program.id)).returning();
      if (!updated) throw new Error('Update returned no row');
      await this.recordEvent(tx, updated, { eventType: 'retired', fromStatus: program.status, toStatus: 'retired', version: updated.currentVersion, actorUserId });
      return { ...updated, config: await this.currentConfig(tx, updated) };
    });
  }

  /**
   * Keeps a LEGACY programme in step with the existing loyalty settings screen: an existing business that edits its points-per-currency-unit
   * or check-in points keeps working exactly as before, as a new version of its legacy LP-03 programme (future events only). A business on
   * any other programme is not affected by those two settings.
   */
  async syncLegacySettings(
    businessId: string,
    actorUserId: string,
    settings: { pointsPerCurrencyUnit: string; pointsPerCheckin: number },
  ): Promise<boolean> {
    const [active] = await this.db
      .select({ id: loyaltyPrograms.id, legacy: loyaltyPrograms.legacy, type: loyaltyPrograms.type })
      .from(loyaltyPrograms)
      .where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active')))
      .limit(1);
    if (!active || !active.legacy || active.type !== 'LP-03') return false;
    await this.saveConfig(businessId, actorUserId, active.id, {
      pointsPerCurrencyUnit: settings.pointsPerCurrencyUnit,
      pointsPerCheckin: settings.pointsPerCheckin,
      rounding: 'floor',
      legacy: true,
    });
    return true;
  }

  /** Validates a configuration for the preview screen without storing anything. */
  async checkConfig(businessId: string, type: string, config: unknown): Promise<{ config: Record<string, unknown>; currency: string }> {
    const currency = await this.currencyOf(this.db, businessId);
    const checked = this.requireValidConfig(type, config, currency);
    await this.requireValidReferences(this.db, businessId, type, checked);
    return { config: checked, currency };
  }

  /** Records that a new business chose Configure Later: it can join and be served, but earns nothing until a programme is active. */
  async markConfigureLater(businessId: string): Promise<void> {
    await this.db
      .insert(loyaltyProgramSetup)
      .values({ businessId, state: 'pending' })
      .onConflictDoNothing({ target: loyaltyProgramSetup.businessId });
  }

  async setupState(businessId: string): Promise<'legacy' | 'pending' | 'configured'> {
    const [row] = await this.db.select({ state: loyaltyProgramSetup.state }).from(loyaltyProgramSetup).where(eq(loyaltyProgramSetup.businessId, businessId)).limit(1);
    if (row) return row.state as 'pending' | 'configured';
    const [any] = await this.db.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(eq(loyaltyPrograms.businessId, businessId)).limit(1);
    return any ? 'configured' : 'legacy';
  }

  /** Same answer as setupState, for a caller that already listed the business's programmes (saves the second lookup). */
  async setupStateGiven(businessId: string, hasProgrammes: boolean): Promise<'legacy' | 'pending' | 'configured'> {
    const [row] = await this.db.select({ state: loyaltyProgramSetup.state }).from(loyaltyProgramSetup).where(eq(loyaltyProgramSetup.businessId, businessId)).limit(1);
    if (row) return row.state as 'pending' | 'configured';
    return hasProgrammes ? 'configured' : 'legacy';
  }

  // ---- internals ---------------------------------------------------------------------------------------------------------------------

  /** Serialises every programme change for one business, so concurrent activations never interleave. The partial unique index is the backstop. */
  private async lockBusiness(tx: Tx, businessId: string): Promise<void> {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'loyalty-programme:' + businessId}, 0))`);
  }

  private async lockProgram(tx: Tx, businessId: string, programId: string): Promise<LoyaltyProgramRow> {
    const [program] = await tx
      .select()
      .from(loyaltyPrograms)
      .where(and(eq(loyaltyPrograms.id, programId), eq(loyaltyPrograms.businessId, businessId)))
      .for('update');
    if (!program) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
    return program;
  }

  private async currencyOf(tx: Executor, businessId: string): Promise<string> {
    const [business] = await tx.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!business) throw new AppError('Business not found.', 404, 'BUSINESS_NOT_FOUND');
    return business.currency;
  }

  private async currentConfig(tx: Executor, program: LoyaltyProgramRow): Promise<Record<string, unknown>> {
    const [row] = await tx
      .select({ config: loyaltyProgramVersions.config })
      .from(loyaltyProgramVersions)
      .where(and(eq(loyaltyProgramVersions.programId, program.id), eq(loyaltyProgramVersions.version, program.currentVersion)))
      .limit(1);
    if (!row) throw new AppError('The programme has no configuration.', 409, 'PROGRAM_NO_CONFIGURATION');
    return row.config;
  }

  private requireValidConfig(type: string, config: unknown, currency: string): Record<string, unknown> {
    const result = validateProgramConfig(type, config, { currency });
    if (!result.ok) throw new ProgramConfigError(result.errors);
    return result.config;
  }

  /**
   * Checks what a configuration points at: every reward must exist in THIS business, be active and be of a type the programme may award (an LP-01
   * card entitles a free item; the other programmes an earned free item, discount or voucher, never a points-cost reward).
   */
  private async requireValidReferences(tx: Executor, businessId: string, type: string, config: Record<string, unknown>): Promise<void> {
    const ids = [...new Set(programRewardIds(type, config))];
    if (ids.length === 0) return;
    const found = await loadRewardsForValidation(tx, businessId, ids);
    const allowed = allowedRewardTypes(type);
    const bad = ids.filter((id) => {
      const reward = found.find((r) => r.id === id);
      return !reward || reward.status !== 'active' || !allowed.includes(reward.type);
    });
    if (bad.length > 0) {
      const message = type === 'LP-01'
        ? "Choose an active free-item reward from this business's reward catalogue."
        : "Choose active free-item, discount or voucher rewards from this business's reward catalogue.";
      throw new ProgramConfigError([{ path: type === 'LP-01' || type === 'LP-05' ? 'rewardId' : 'rewards', code: 'REWARD_NOT_FOUND', message }]);
    }
  }

  private async insertVersion(tx: Tx, program: LoyaltyProgramRow, version: number, config: Record<string, unknown>, actorUserId: string) {
    await tx.insert(loyaltyProgramVersions).values({
      programId: program.id,
      businessId: program.businessId,
      version,
      config,
      configHash: sql`encode(sha256(convert_to(${JSON.stringify(config)}::jsonb::text, 'UTF8')), 'hex')` as unknown as string,
      createdBy: actorUserId,
    });
  }

  private async recordEvent(
    tx: Tx,
    program: LoyaltyProgramRow,
    event: { eventType: (typeof loyaltyProgramEvents.$inferInsert)['eventType']; fromStatus?: string; toStatus?: string; version?: number; actorUserId: string; metadata?: Record<string, unknown> },
  ) {
    await tx.insert(loyaltyProgramEvents).values({
      businessId: program.businessId,
      programId: program.id,
      eventType: event.eventType,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      version: event.version ?? null,
      actorUserId: event.actorUserId,
      metadata: event.metadata ?? {},
    });
  }

  /** Only the business Owner (the system Owner role, business-wide) may activate, pause, switch or retire the primary programme. */
  private async requireOwner(tx: Tx, userId: string, businessId: string): Promise<void> {
    const [grant] = await tx
      .select({ id: userBusinessRoles.id })
      .from(userBusinessRoles)
      .innerJoin(roles, eq(roles.id, userBusinessRoles.roleId))
      .where(
        and(
          eq(userBusinessRoles.userId, userId),
          eq(userBusinessRoles.businessId, businessId),
          sql`${userBusinessRoles.branchId} IS NULL`,
          eq(roles.name, OWNER_ROLE_NAME),
          eq(roles.isSystem, true),
        ),
      )
      .limit(1);
    if (!grant) throw new AppError('Only the business Owner can activate or switch the loyalty programme.', 403, 'PROGRAM_OWNER_REQUIRED');
  }
}

export class ProgramConfigError extends AppError {
  constructor(readonly issues: readonly ProgramConfigIssue[]) {
    super('The programme configuration is not valid.', 422, 'PROGRAM_CONFIG_INVALID', issues);
  }
}
