import { describe, expect, it } from 'vitest';
import { estimateStarterCosts, starterSetupSchema, STARTER_COST_ACCEPTANCE_VERSION, STARTER_COST_ACCEPTANCE_WORDING, STARTER_DEFAULTS } from '@echo-grid-feedback/shared-types';

describe('Tentaship Starter Loyalty (D12)', () => {
  it('carries the approved defaults and the approved wording verbatim', () => {
    expect(STARTER_DEFAULTS).toEqual({ pointsPerCurrencyUnit: '1', pointsPerCheckin: 0, rewardThresholdPoints: 100 });
    expect(STARTER_COST_ACCEPTANCE_WORDING).toBe(
      'Creating a loyalty programme is free. Your business is responsible for the cost of rewards you offer. Tentaship does not fund, reimburse or guarantee those rewards. Review your earning rules and reward costs before activating your programme.',
    );
  });
  it('estimates the spend needed and the cost share from the merchant\'s own inputs; unknown stays unknown, never zero', () => {
    expect(estimateStarterCosts({ pointsPerCurrencyUnit: '1', rewardThresholdPoints: 100, rewardCost: 5 })).toEqual({ spendToEarnReward: 100, rewardCost: 5, rewardCostPercentOfSpend: 5 });
    expect(estimateStarterCosts({ pointsPerCurrencyUnit: '2.5', rewardThresholdPoints: 100 })).toEqual({ spendToEarnReward: 40, rewardCost: null, rewardCostPercentOfSpend: null });
    expect(estimateStarterCosts({ pointsPerCurrencyUnit: 'abc', rewardThresholdPoints: 100, rewardCost: 5 }).spendToEarnReward).toBeNull();
    expect(estimateStarterCosts({ pointsPerCurrencyUnit: '0', rewardThresholdPoints: 100, rewardCost: 5 }).rewardCostPercentOfSpend).toBeNull();
  });
  it('accepts a draft without acceptance, requires the exact version to carry one, and refuses unknown fields', () => {
    const base = { pointsPerCurrencyUnit: '1', reward: { name: 'Free coffee', pointsCost: 100 } };
    expect(starterSetupSchema.safeParse(base).success).toBe(true);
    expect(starterSetupSchema.parse(base).activate).toBe(false);
    expect(starterSetupSchema.safeParse({ ...base, activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }).success).toBe(true);
    expect(starterSetupSchema.safeParse({ ...base, acceptCosts: 'other' }).success).toBe(false);
    expect(starterSetupSchema.safeParse({ ...base, platformFunded: true }).success).toBe(false);
    expect(starterSetupSchema.safeParse({ ...base, reward: { name: '', pointsCost: 100 } }).success).toBe(false);
    expect(starterSetupSchema.safeParse({ ...base, reward: { name: 'x', pointsCost: 0 } }).success).toBe(false);
  });
});
