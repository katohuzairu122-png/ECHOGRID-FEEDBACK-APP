import { describe, expect, it } from 'vitest';
import { LOYALTY_FAMILIES, LOYALTY_FAMILY_DEFINITIONS, LOYALTY_PROGRAM_TYPES, familyAvailability, familyOfProgramme } from '@echo-grid-feedback/shared-types';

describe('D12-MASTER-R01 eight loyalty families', () => {
  it('defines exactly the eight approved families, each once, and no ninth Starter family', () => {
    expect([...LOYALTY_FAMILIES]).toEqual(['frequency', 'points', 'tiered', 'cashback', 'subscription', 'referral', 'achievement', 'coalition']);
    expect(LOYALTY_FAMILY_DEFINITIONS.map((d) => d.family)).toEqual([...LOYALTY_FAMILIES]);
  });
  it('classifies every existing LP programme type exactly once and keeps the identifiers', () => {
    for (const type of LOYALTY_PROGRAM_TYPES) {
      expect(LOYALTY_FAMILY_DEFINITIONS.filter((d) => d.programmeTypes.includes(type))).toHaveLength(1);
    }
    expect(familyOfProgramme('LP-01')).toBe('frequency');
    expect(familyOfProgramme('LP-03')).toBe('points');
    expect(familyOfProgramme('LP-04')).toBe('achievement');
    expect(familyOfProgramme('LP-07')).toBe('achievement');
  });
  it('Points is the Starter entry; families without a runtime are gated and never enabled', () => {
    expect(familyAvailability('points')).toEqual({ available: true, entry: { kind: 'starter' } });
    expect(familyAvailability('tiered')).toMatchObject({ available: true });
    for (const family of ['cashback', 'subscription', 'referral', 'coalition'] as const) expect(familyAvailability(family).available).toBe(false);
    expect(familyAvailability('subscription')).toEqual({ available: false, gate: 'NEEDS_PAYMENT_INFRASTRUCTURE' });
  });
});
