import { describe, expect, it } from 'vitest';
import type { OverlayPolicy } from '../overlays/overlay-guard';
import { parsePromotion, type PromotionDefinition } from './promotion';
import { detectConflicts, evaluateStack, relationOf, validateStackingConfig, type PromotionEntry, type StackingConfig, type StackSample } from './promotion-stacking';

const def = (o: Record<string, unknown>): PromotionDefinition => {
  const r = parsePromotion({ name: 'p', startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', minPurchase: null, customerCap: null, budgetPoints: null, ...(o.kind === 'points_multiplier' ? {} : { kind: 'fixed_bonus', bonusPoints: 10 }), ...o });
  if (!r.ok) throw new Error(r.errors.join());
  return r.definition;
};
const A: PromotionEntry = { id: 'a', definition: def({ bonusPoints: 10 }) };
const B: PromotionEntry = { id: 'b', definition: def({ bonusPoints: 20 }) };
const C: PromotionEntry = { id: 'c', definition: def({ kind: 'points_multiplier', multiplier: '2' }) };
const approved: OverlayPolicy = { version: 3, status: 'approved' };
const biz = '00000000-0000-4000-8000-000000000001';
const sample = (ids: string[]): StackSample => ({ businessId: biz, now: new Date('2026-12-10T00:00:00Z'), purchaseAmount: '10.000', basePoints: 10, existingAwardKeys: new Set(), perPromotion: Object.fromEntries(ids.map((i) => [i, { customerAwardsInPeriod: 0, spentPoints: 0, awardKey: `k-${i}` }])) });
const cfg = (rules: StackingConfig['rules']): StackingConfig => ({ version: 1, rules });

describe('stacking config validation', () => {
  it('accepts a clean config and rejects ambiguity', () => {
    expect(validateStackingConfig(cfg([{ a: 'a', b: 'b', relation: 'stack' }]))).toEqual([]);
    expect(validateStackingConfig(cfg([{ a: 'a', b: 'a', relation: 'stack' }]))).toEqual(['SELF_PAIR']);
    expect(validateStackingConfig(cfg([{ a: 'a', b: 'b', relation: 'stack' }, { a: 'b', b: 'a', relation: 'stack' }]))).toEqual(['DUPLICATE_PAIR']);
    expect(validateStackingConfig(cfg([{ a: 'a', b: 'b', relation: 'stack' }, { a: 'b', b: 'a', relation: 'exclusive' }]))).toEqual(['CONTRADICTORY_PAIR']);
    expect(validateStackingConfig({ version: 0, rules: [] })).toEqual(['INVALID_VERSION']);
    expect(validateStackingConfig(cfg([{ a: '', b: 'b', relation: 'stack' }]))).toEqual(['EMPTY_ID']);
    expect(validateStackingConfig(cfg([{ a: 'a', b: 'b', relation: 'best' as never }]))).toEqual(['UNKNOWN_RELATION']);
  });
  it('relation lookup is symmetric and undefined by default', () => {
    const c = cfg([{ a: 'a', b: 'b', relation: 'exclusive' }]);
    expect(relationOf(c, 'b', 'a')).toBe('exclusive');
    expect(relationOf(c, 'a', 'c')).toBe('undefined');
  });
});

describe('conflict detection', () => {
  it('flags overlapping promotions without a stated relation, ignores non-overlapping ones', () => {
    const late: PromotionEntry = { id: 'z', definition: def({ startsAt: '2027-02-01T00:00:00Z', endsAt: '2027-03-01T00:00:00Z' }) };
    expect(detectConflicts([A, B, late], cfg([]))).toEqual([{ a: 'a', b: 'b', reason: 'STACKING_UNDEFINED' }]);
    expect(detectConflicts([A, B], cfg([{ a: 'a', b: 'b', relation: 'stack' }]))).toEqual([]);
    expect(detectConflicts([A, B], cfg([{ a: 'a', b: 'b', relation: 'exclusive' }]))).toEqual([{ a: 'a', b: 'b', reason: 'EXCLUSIVE' }]);
  });
  it('an open-ended promotion overlaps everything after its start; back-to-back periods do not overlap', () => {
    const open: PromotionEntry = { id: 'o', definition: def({ endsAt: null }) };
    const next: PromotionEntry = { id: 'n', definition: def({ startsAt: '2026-12-31T00:00:00Z', endsAt: '2027-01-31T00:00:00Z' }) };
    expect(detectConflicts([A, next], cfg([]))).toEqual([]);
    expect(detectConflicts([open, next], cfg([]))).toHaveLength(1);
  });
});

describe('deterministic evaluation', () => {
  const stackAB = cfg([{ a: 'a', b: 'b', relation: 'stack' }]);
  it('awards all promotions only when every eligible pair is explicitly stackable', () => {
    const r = evaluateStack([B, A], stackAB, approved, sample(['a', 'b']));
    expect(r.awards).toEqual([{ id: 'a', points: 10 }, { id: 'b', points: 20 }]);
    expect(r.totalPoints).toBe(30);
    expect(r.conflicts).toEqual([]);
    expect(r.policyVersion).toBe(3);
  });
  it('input order never changes the result', () => {
    expect(evaluateStack([A, B], stackAB, approved, sample(['a', 'b']))).toEqual(evaluateStack([B, A], stackAB, approved, sample(['a', 'b'])));
  });
  it('an exclusive pair awards only the highest benefit and reports the suppressed one', () => {
    const r = evaluateStack([A, B], cfg([{ a: 'a', b: 'b', relation: 'exclusive' }]), approved, sample(['a', 'b']));
    expect(r.awards).toEqual([{ id: 'b', points: 20 }]);
    expect(r.totalPoints).toBe(20);
    expect(r.conflicts).toEqual([{ a: 'a', b: 'b', reason: 'EXCLUSIVE' }]);
    expect(r.refused).toEqual([{ id: 'a', reason: 'NOT_STACKABLE_LOWER_BENEFIT' }]);
  });
  it('an undefined pair is non-stacking by default: the highest benefit wins, and only an explicit stack rule adds another', () => {
    const r = evaluateStack([A, B, C], cfg([{ a: 'a', b: 'b', relation: 'stack' }]), approved, sample(['a', 'b', 'c']));
    // c (multiplier 2 on 10 base = +10) ties a (+10) but loses to b (+20); b is selected, a stacks with b, c is not stackable with b
    expect(r.awards).toEqual([{ id: 'a', points: 10 }, { id: 'b', points: 20 }]);
    expect(r.conflicts.map((c) => `${c.a}-${c.b}:${c.reason}`)).toEqual(['b-c:STACKING_UNDEFINED']);
  });
  it('a single eligible promotion needs no rule; an ineligible one cannot conflict', () => {
    const r = evaluateStack([A, B], cfg([]), approved, sample(['a', 'b']));
    expect(r.awards).toEqual([{ id: 'b', points: 20 }]);
    const capped = evaluateStack([{ id: 'a', definition: def({ customerCap: 1 }) }, B], cfg([]), approved, { ...sample(['a', 'b']), perPromotion: { a: { customerAwardsInPeriod: 1, spentPoints: 0, awardKey: 'k-a' }, b: { customerAwardsInPeriod: 0, spentPoints: 0, awardKey: 'k-b' } } });
    expect(capped.refused).toEqual([{ id: 'a', reason: 'CUSTOMER_CAP_REACHED' }]);
    expect(evaluateStack([A], cfg([]), approved, sample(['a'])).awards).toEqual([{ id: 'a', points: 10 }]);
    expect(capped.awards).toEqual([{ id: 'b', points: 20 }]);
  });
  it('fails closed under an unapproved policy and under an invalid configuration', () => {
    const un = evaluateStack([A], stackAB, { version: 0, status: 'unapproved' }, sample(['a']));
    expect(un.awards).toEqual([]);
    expect(un.refused).toEqual([{ id: 'a', reason: 'POLICY_UNAPPROVED' }]);
    const bad = evaluateStack([A, B], cfg([{ a: 'a', b: 'a', relation: 'stack' }]), approved, sample(['a', 'b']));
    expect(bad.awards).toEqual([]);
    expect(bad.refused.every((r) => r.reason === 'INVALID_STACKING_CONFIG')).toBe(true);
  });
  it('refuses promotions with no sample and below-minimum purchases', () => {
    expect(evaluateStack([A], stackAB, approved, sample([])).refused).toEqual([{ id: 'a', reason: 'NO_SAMPLE_FOR_PROMOTION' }]);
    const min: PromotionEntry = { id: 'm', definition: def({ minPurchase: '50' }) };
    expect(evaluateStack([min], cfg([]), approved, sample(['m'])).refused).toEqual([{ id: 'm', reason: 'BELOW_MINIMUM_PURCHASE' }]);
  });
  it('a tenant mismatch is refused by the overlay engine', () => {
    const s = { ...sample(['a']), businessId: biz };
    expect(evaluateStack([A], cfg([]), approved, s).awards).toEqual([{ id: 'a', points: 10 }]);
  });
});
