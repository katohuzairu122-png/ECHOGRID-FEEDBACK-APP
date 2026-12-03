import { describe, expect, it } from 'vitest';
import { explicitStacking, selectPromotions, SelectionPolicyError } from './promotion-selection';

const none = (): boolean => false;
const all = (): boolean => true;

describe('CCP-OD-02 promotion selection', () => {
  it("locked awards are never re-ranked and block a lower benefit on re-evaluation", () => {
    const r = selectPromotions([{ id: "a", points: 5 }], none, [{ id: "b", points: 9 }]);
    expect(r.selected).toEqual([]);
    expect(r.suppressed).toEqual([{ id: "a", reason: "NOT_STACKABLE_LOWER_BENEFIT", beatenBy: "b" }]);
    expect(selectPromotions([{ id: "a", points: 5 }], all, [{ id: "b", points: 9 }]).selected).toEqual([{ id: "a", points: 5 }]);
    expect(selectPromotions([{ id: "a", points: 20 }], none, [{ id: "b", points: 9 }]).selected).toEqual([]);
  });
  it('is non-stacking by default and picks the highest comparable benefit', () => {
    const r = selectPromotions([{ id: 'a', points: 5 }, { id: 'b', points: 9 }, { id: 'c', points: 7 }], none);
    expect(r.selected).toEqual([{ id: 'b', points: 9 }]);
    expect(r.suppressed).toEqual([{ id: 'c', reason: 'NOT_STACKABLE_LOWER_BENEFIT', beatenBy: 'b' }, { id: 'a', reason: 'NOT_STACKABLE_LOWER_BENEFIT', beatenBy: 'b' }]);
  });
  it('breaks ties on the lowest id and never depends on input order', () => {
    const x = selectPromotions([{ id: 'z', points: 5 }, { id: 'm', points: 5 }, { id: 'a', points: 5 }], none);
    const y = selectPromotions([{ id: 'a', points: 5 }, { id: 'm', points: 5 }, { id: 'z', points: 5 }], none);
    expect(x).toEqual(y);
    expect(x.selected).toEqual([{ id: 'a', points: 5 }]);
  });
  it('stacks only with EVERY already-selected promotion, not on the strength of one pair', () => {
    const stack = (a: string, b: string): boolean => [a, b].sort().join('') === 'ab' || [a, b].sort().join('') === 'ac';
    const r = selectPromotions([{ id: 'a', points: 9 }, { id: 'b', points: 5 }, { id: 'c', points: 4 }], stack);
    expect(r.selected.map((s) => s.id)).toEqual(['a', 'b']); // c stacks with a but not with b, so it is suppressed
    expect(r.suppressed).toEqual([{ id: 'c', reason: 'NOT_STACKABLE_LOWER_BENEFIT', beatenBy: 'b' }]);
    expect(selectPromotions([{ id: 'a', points: 9 }, { id: 'b', points: 5 }], all).selected).toHaveLength(2);
  });
  it('requires symmetric agreement from the stacking predicate', () => {
    const oneWay = (a: string, b: string): boolean => a === 'a' && b === 'b';
    expect(selectPromotions([{ id: 'a', points: 9 }, { id: 'b', points: 5 }], oneWay).selected).toHaveLength(1);
  });
  it('refuses non-comparable or non-whole benefits so a financial value can never be ranked against points', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) expect(() => selectPromotions([{ id: 'a', points: bad }], none)).toThrow(SelectionPolicyError);
    expect(() => selectPromotions([{ id: 'a', points: 1 }, { id: 'a', points: 2 }], none)).toThrow(SelectionPolicyError);
    expect(selectPromotions([], none)).toEqual({ selected: [], suppressed: [] });
  });
  it('explicit stacking is one-sided-or-mutual, never self, never inferred', () => {
    const f = explicitStacking(new Map([['a', new Set(['b'])]]));
    expect(f('a', 'b')).toBe(true);
    expect(f('b', 'a')).toBe(true);
    expect(f('a', 'a')).toBe(false);
    expect(f('a', 'c')).toBe(false);
    expect(explicitStacking(new Map())('a', 'b')).toBe(false);
  });
});
