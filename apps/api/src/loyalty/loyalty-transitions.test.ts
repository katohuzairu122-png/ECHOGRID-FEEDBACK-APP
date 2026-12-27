import { describe, expect, it } from 'vitest';
import { assessCombination, assessTransition, TRANSITION_PROHIBITED, TRANSITION_STEPS } from '@echo-grid-feedback/shared-types';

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
