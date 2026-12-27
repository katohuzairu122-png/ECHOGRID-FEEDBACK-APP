import { and, eq, isNull, sql } from 'drizzle-orm';
import { STARTER_COST_ACCEPTANCE_VERSION, type StarterIdentity, type StarterSetupInput, type StarterStep } from '@echo-grid-feedback/shared-types';
import type { Db } from '../../db/client';
import { loyaltyRewards, loyaltyStarterDrafts } from '../../db/schema';
import { createRepositories } from '../../repositories';
import { AppError } from '../../lib/errors';
import { LoyaltyRewardService } from '../loyalty-reward.service';
import { LoyaltyCardDesignService } from '../card-design/card-design.service';
import { LoyaltyProgramService } from './program.service';

export interface StarterLoyaltyInput extends StarterSetupInput { programmeId?: string | undefined; rewardId?: string | undefined }
/** `identity`: published = live card; saved = kept as a draft design; selections_only = card designs switched off, choices remembered; none = no identity sent. */
export interface StarterLoyaltyResult { programmeId: string; rewardId: string; status: 'draft' | 'active'; identity: 'none' | 'selections_only' | 'saved' | 'published' }
export interface StarterDraftView {
  programmeId: string; rewardId: string | null; step: StarterStep; identity: Partial<StarterIdentity>;
  pointsPerCurrencyUnit: string; pointsPerCheckin: number; reward: { name: string; description: string; pointsCost: number } | null;
}

/**
 * TENTASHIP-D12 / D12-MASTER-R01: Tentaship Starter Loyalty. Saves or activates the EXISTING spend-and-earn programme (LP-03) together with one points-redeemed reward
 * through the existing services, so every validation, tenant check and the Owner-only activation rule still applies. A draft is INACTIVE (programme in
 * draft, reward inactive). Activation needs the exact approved cost-acceptance version and no other active programme (switching programmes keeps its
 * own confirmed screen); the reward only becomes active after the programme did. The exact unfinished stage and the identity selections are remembered in
 * `loyalty_starter_drafts` (one open set-up per business, so a resume never duplicates); the identity is also written to the existing card-design draft
 * when that control is on, and published only after the programme is active.
 */
export class StarterLoyaltyService {
  private readonly programmes: LoyaltyProgramService;
  private readonly rewards: LoyaltyRewardService;
  private readonly designs: LoyaltyCardDesignService;
  constructor(private readonly db: Db, private readonly moneyScale: (businessId: string) => Promise<number>, private readonly cardDesignsEnabled = false) {
    this.programmes = new LoyaltyProgramService(db);
    this.rewards = new LoyaltyRewardService(createRepositories(db), moneyScale);
    this.designs = new LoyaltyCardDesignService(db);
  }

  async save(businessId: string, userId: string, input: StarterLoyaltyInput): Promise<StarterLoyaltyResult> {
    if (input.activate && input.acceptCosts !== STARTER_COST_ACCEPTANCE_VERSION) {
      throw new AppError('Accept the cost terms before activating.', 422, 'STARTER_COST_ACCEPTANCE_REQUIRED');
    }
    // Use the same transaction-level advisory lock as every programme
    // mutation, across the whole starter pair (incl. saved identity/design).
    // Nested service transactions share this handle and use savepoints.
    if (Boolean(input.programmeId) !== Boolean(input.rewardId)) {
      throw new AppError('Both saved Starter draft identifiers are required.', 409, 'STARTER_DRAFT_PAIR_REQUIRED');
    }
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'loyalty-programme:' + businessId}, 0))`);
      return new StarterLoyaltyService(tx, this.moneyScale, this.cardDesignsEnabled).saveLocked(businessId, userId, input);
    });
  }

  private async saveLocked(businessId: string, userId: string, input: StarterLoyaltyInput): Promise<StarterLoyaltyResult> {
    if (input.activate && (await this.programmes.list(businessId)).some((p) => p.status === 'active')) {
      throw new AppError('Another loyalty programme is already active. Use the programme screen to switch.', 409, 'STARTER_PROGRAMME_ALREADY_ACTIVE');
    }
    const config = { pointsPerCurrencyUnit: input.pointsPerCurrencyUnit, pointsPerCheckin: input.pointsPerCheckin };
    // The server-owned open draft is the sole authority for pair identity.
    // Explicit IDs are hints, not a way to bind or edit another reward.
    const open = await this.openDraft(businessId);
    if (input.programmeId && (!open || input.programmeId !== open.programmeId || input.rewardId !== open.rewardId)) {
      throw new AppError('Starter draft is not bound to these identifiers.', 409, 'STARTER_DRAFT_PAIR_REQUIRED');
    }
    let programmeId: string;
    let rewardId: string;
    const fields = { name: input.reward.name, description: input.reward.description, pointsCost: input.reward.pointsCost };
    if (open) {
      const existing = await this.programmes.get(businessId, open.programmeId);
      if (existing.type !== 'LP-03' || !['draft', 'validated'].includes(existing.status)) {
        throw new AppError('Only an unfinished starter programme can be changed here.', 409, 'STARTER_PROGRAMME_NOT_EDITABLE');
      }
      const reward = open.rewardId ? await createRepositories(this.db).loyaltyRewards.lockForUpdate(open.rewardId, businessId) : undefined;
      if (!reward || reward.status !== 'inactive' || reward.type !== 'points' || reward.branchId !== null) {
        throw new AppError('The bound inactive Starter reward is unavailable.', 409, 'STARTER_DRAFT_PAIR_REQUIRED');
      }
      programmeId = (await this.programmes.saveConfig(businessId, userId, open.programmeId, config)).id;
      rewardId = (await this.rewards.update(reward.id, businessId, { ...fields, status: 'inactive' }, userId)).id;
    } else {
      // Close stale setups only under the business lock. Do not infer pairs
      // from historical unbound programmes or similarly named rewards.
      await this.db.update(loyaltyStarterDrafts).set({ completedAt: new Date() }).where(and(eq(loyaltyStarterDrafts.businessId, businessId), isNull(loyaltyStarterDrafts.completedAt)));
      rewardId = (await this.rewards.create(businessId, fields, userId, { initialStatus: 'inactive' })).id;
      programmeId = (await this.programmes.createDraft(businessId, userId, { type: 'LP-03', config })).id;
    }
    let identity: StarterLoyaltyResult['identity'] = 'none';
    await this.rememberDraft(businessId, userId, programmeId, rewardId, input.step ?? 'earning', input.identity);
    if (input.identity) identity = await this.saveDesign(businessId, userId, programmeId, input.identity);
    if (!input.activate) return { programmeId, rewardId, status: 'draft', identity };
    await this.programmes.validate(businessId, userId, programmeId);
    await this.programmes.activate(businessId, userId, programmeId, { starterCostAcceptance: STARTER_COST_ACCEPTANCE_VERSION });
    await this.rewards.update(rewardId, businessId, { status: 'active' }, userId);
    await this.db.update(loyaltyStarterDrafts).set({ completedAt: new Date(), updatedAt: new Date(), updatedBy: userId }).where(and(eq(loyaltyStarterDrafts.programId, programmeId), eq(loyaltyStarterDrafts.businessId, businessId)));
    if (identity === 'saved') identity = await this.publishDesign(businessId, programmeId);
    return { programmeId, rewardId, status: 'active', identity };
  }

  /** The open (unfinished) set-up of this business, or null. Everything is scoped by the caller's business. */
  async openDraft(businessId: string): Promise<StarterDraftView | null> {
    const [row] = await this.db.select().from(loyaltyStarterDrafts)
      .where(and(eq(loyaltyStarterDrafts.businessId, businessId), isNull(loyaltyStarterDrafts.completedAt))).limit(1);
    if (!row) return null;
    const programme = await this.programmes.get(businessId, row.programId);
    if (!['draft', 'validated'].includes(programme.status)) return null;
    const cfg = (programme.config ?? {}) as { pointsPerCurrencyUnit?: string; pointsPerCheckin?: number };
    const [reward] = row.rewardId
      ? await this.db.select().from(loyaltyRewards).where(and(eq(loyaltyRewards.id, row.rewardId), eq(loyaltyRewards.businessId, businessId), eq(loyaltyRewards.isDeleted, false))).limit(1)
      : [];
    return {
      programmeId: row.programId, rewardId: row.rewardId, step: row.step, identity: row.identity as Partial<StarterIdentity>,
      pointsPerCurrencyUnit: cfg.pointsPerCurrencyUnit ?? '1', pointsPerCheckin: cfg.pointsPerCheckin ?? 0,
      reward: reward ? { name: reward.name, description: reward.description ?? '', pointsCost: reward.pointsCost ?? 0 } : null,
    };
  }

  private async rememberDraft(businessId: string, userId: string, programmeId: string, rewardId: string, step: StarterStep, identity?: StarterIdentity) {
    const set = { rewardId, step, ...(identity ? { identity } : {}), updatedAt: new Date(), updatedBy: userId };
    await this.db.insert(loyaltyStarterDrafts).values({ businessId, programId: programmeId, rewardId, step, identity: identity ?? {}, updatedBy: userId })
      .onConflictDoUpdate({ target: loyaltyStarterDrafts.programId, set });
  }

  private async saveDesign(businessId: string, userId: string, programmeId: string, identity: StarterIdentity): Promise<StarterLoyaltyResult['identity']> {
    if (!this.cardDesignsEnabled) return 'selections_only';
    const overrides = { ...identity };
    const draft = (await this.designs.list(businessId, programmeId)).find((d) => d.status === 'draft');
    if (draft) await this.designs.updateDraft(businessId, draft.id, { ...(draft.design as Record<string, unknown>), ...overrides });
    else await this.designs.createDraftFromStarter(businessId, userId, programmeId, 'LP-03.classic', overrides);
    return 'saved';
  }

  private async publishDesign(businessId: string, programmeId: string): Promise<StarterLoyaltyResult['identity']> {
    const draft = (await this.designs.list(businessId, programmeId)).find((d) => d.status === 'draft');
    if (!draft) return 'saved';
    try { await this.designs.publish(businessId, draft.id); return 'published'; } catch { return 'saved'; }
  }
}
