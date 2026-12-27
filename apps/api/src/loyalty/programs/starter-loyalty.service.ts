import { STARTER_COST_ACCEPTANCE_VERSION, type StarterSetupInput } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { createRepositories } from '../../repositories';
import { AppError } from '../../lib/errors';
import { LoyaltyRewardService } from '../loyalty-reward.service';
import { LoyaltyProgramService } from './program.service';

export interface StarterLoyaltyInput extends StarterSetupInput { programmeId?: string | undefined; rewardId?: string | undefined }
export interface StarterLoyaltyResult { programmeId: string; rewardId: string; status: 'draft' | 'active' }

/**
 * TENTASHIP-D12: Tentaship Starter Loyalty. Saves or activates the EXISTING spend-and-earn programme (LP-03) together with one points-redeemed reward
 * through the existing services, so every validation, tenant check and the Owner-only activation rule still applies. A draft is INACTIVE (programme in
 * draft, reward inactive). Activation needs the exact approved cost-acceptance version and no other active programme (switching programmes keeps its
 * own confirmed screen); the reward only becomes active after the programme did, so a customer never sees a reward before the merchant accepted the costs.
 */
export class StarterLoyaltyService {
  private readonly programmes: LoyaltyProgramService;
  private readonly rewards: LoyaltyRewardService;
  constructor(db: Database, moneyScale: (businessId: string) => Promise<number>) {
    this.programmes = new LoyaltyProgramService(db);
    this.rewards = new LoyaltyRewardService(createRepositories(db), moneyScale);
  }

  async save(businessId: string, userId: string, input: StarterLoyaltyInput): Promise<StarterLoyaltyResult> {
    if (input.activate && input.acceptCosts !== STARTER_COST_ACCEPTANCE_VERSION) {
      throw new AppError('Accept the cost terms before activating.', 422, 'STARTER_COST_ACCEPTANCE_REQUIRED');
    }
    if (input.activate && (await this.programmes.list(businessId)).some((p) => p.status === 'active')) {
      throw new AppError('Another loyalty programme is already active. Use the programme screen to switch.', 409, 'STARTER_PROGRAMME_ALREADY_ACTIVE');
    }
    const config = { pointsPerCurrencyUnit: input.pointsPerCurrencyUnit, pointsPerCheckin: input.pointsPerCheckin };
    let programmeId: string;
    if (input.programmeId) {
      const existing = await this.programmes.get(businessId, input.programmeId);
      if (existing.type !== 'LP-03' || !['draft', 'validated'].includes(existing.status)) {
        throw new AppError('Only an unfinished starter programme can be changed here.', 409, 'STARTER_PROGRAMME_NOT_EDITABLE');
      }
      programmeId = (await this.programmes.saveConfig(businessId, userId, input.programmeId, config)).id;
    } else {
      programmeId = (await this.programmes.createDraft(businessId, userId, { type: 'LP-03', config })).id;
    }
    const fields = { name: input.reward.name, description: input.reward.description, pointsCost: input.reward.pointsCost };
    let rewardId: string;
    if (input.rewardId) {
      rewardId = (await this.rewards.update(input.rewardId, businessId, { ...fields, status: 'inactive' }, userId)).id;
    } else {
      const created = await this.rewards.create(businessId, fields, userId);
      rewardId = (await this.rewards.update(created.id, businessId, { status: 'inactive' }, userId)).id;
    }
    if (!input.activate) return { programmeId, rewardId, status: 'draft' };
    await this.programmes.validate(businessId, userId, programmeId);
    await this.programmes.activate(businessId, userId, programmeId);
    await this.rewards.update(rewardId, businessId, { status: 'active' }, userId);
    return { programmeId, rewardId, status: 'active' };
  }
}
