import { describe, expect, it } from 'vitest';
import { assessCombination, assessTransition, canonicalTransitionImpact, TRANSITION_KEY_PATTERN, TRANSITION_PROHIBITED, TRANSITION_STEPS, transitionEligibility } from '@echo-grid-feedback/shared-types';

const base = { fromFamily: 'points', toFamily: 'frequency', outstandingPoints: 0, activeRewards: 0, ownerAcknowledged: true } as const;

describe('D12-MASTER-R01 transitions and combinations', () => {
  it('allows a clean replacement only with the Owner acknowledgement, and keeps the nine-step lifecycle and the prohibitions', () => {
    expect(assessTransition(base).allowed).toBe(true);
    expect(assessTransition({ ...base, ownerAcknowledged: false }).blockers).toContain('OWNER_ACKNOWLEDGEMENT_REQUIRED');
    const a = assessTransition(base);
    expect(a.steps).toEqual(TRANSITION_STEPS);
    expect(TRANSITION_STEPS).toHaveLength(9);
    expect(a.prohibited).toEqual(TRANSITION_PROHIBITED);
    expect(a.prohibited).toEqual(expect.arrayContaining(['erase_balances', 'cancel_earned_rewards', 'silent_conversion', 'duplicate_issuance', 'displace_through_starter_endpoint']));
  });
  it('never converts points automatically: outstanding balances across families need an authorised policy, so the transition is blocked', () => {
    const a = assessTransition({ ...base, outstandingPoints: 40 });
    expect(a.allowed).toBe(false);
    expect(a.blockers).toContain('CONVERSION_POLICY_NOT_AUTHORISED');
    expect(a.conversion).toBe('requires_authorisation');
    expect(assessTransition({ ...base, toFamily: 'points', outstandingPoints: 40 }).conversion).toBe('none');
  });
  it('refuses a gated target family', () => {
    expect(assessTransition({ ...base, toFamily: 'cashback' }).blockers).toContain('TARGET_NOT_AVAILABLE');
  });
  it('keeps the single active programme: more than one family is not compatible; stacking and duplicate issuance stay refused', () => {
    expect(assessCombination(['points'])).toMatchObject({ compatible: true });
    const c = assessCombination(['points', 'frequency']);
    expect(c).toMatchObject({ compatible: false, reason: 'SINGLE_ACTIVE_PROGRAMME', stacking: 'one_reward_per_redemption', duplicateIssuance: 'refused' });
  });
});

describe('executable transition contract (D12-MASTER-R02 R03)', () => {
  const impact = { currentProgrammeId: 'a', currentType: 'LP-01', currentVersion: 1, targetProgrammeId: 'b', targetType: 'LP-03', targetVersion: 2, targetStatus: 'validated', outstandingPoints: 5, accountsWithBalance: 1, availableEntitlements: 0, unconfirmedRedemptions: 0 };
  it('the canonical impact text changes when any previewed fact changes', () => {
    const base = canonicalTransitionImpact(impact);
    for (const key of Object.keys(impact) as (keyof typeof impact)[]) {
      const changed = { ...impact, [key]: typeof impact[key] === 'number' ? (impact[key] as number) + 1 : `${String(impact[key])}x` };
      expect(canonicalTransitionImpact(changed as typeof impact), key).not.toBe(base);
    }
    expect(canonicalTransitionImpact({ ...impact })).toBe(base);
  });
  it('eligibility reports every reason and nothing for an activatable target', () => {
    expect(transitionEligibility({ hasActive: true, targetIsActive: false, targetStatus: 'validated', targetAvailable: true })).toEqual([]);
    expect(transitionEligibility({ hasActive: true, targetIsActive: false, targetStatus: 'inactive', targetAvailable: true })).toEqual([]);
    expect(transitionEligibility({ hasActive: false, targetIsActive: true, targetStatus: 'draft', targetAvailable: false })).toEqual(['NO_ACTIVE_PROGRAMME', 'TARGET_ALREADY_ACTIVE', 'TARGET_STATUS_NOT_ACTIVATABLE', 'TARGET_TYPE_UNAVAILABLE']);
    expect(transitionEligibility({ hasActive: true, targetIsActive: false, targetStatus: 'retired', targetAvailable: true })).toEqual(['TARGET_STATUS_NOT_ACTIVATABLE']);
  });
  it('the idempotency key accepts safe identifiers only', () => {
    for (const ok of ['abcdefgh', 'tr_2026-12-27:abc.1', 'a'.repeat(100)]) expect(TRANSITION_KEY_PATTERN.test(ok), ok).toBe(true);
    for (const bad of ['short', 'has space here', 'a'.repeat(101), 'semi;colon-key', "quote'key-1234"]) expect(TRANSITION_KEY_PATTERN.test(bad), bad).toBe(false);
  });
});

