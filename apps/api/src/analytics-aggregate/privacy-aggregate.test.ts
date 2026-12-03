import { describe, expect, it } from 'vitest';
import { AnalyticsPolicyError, aggregate, type AnalyticsFact } from './privacy-aggregate';

const f = (customerId: string, dimension: string, amount = '1.000'): AnalyticsFact => ({ customerId, dimension, amount });
const many = (dim: string, n: number, prefix = dim, amount = '2.500') => Array.from({ length: n }, (_, i) => f(`${prefix}${i}`, dim, amount));

describe('privacy aggregate', () => {
  it('requires an explicit minCellSize of at least 2', () => {
    for (const k of [undefined, 0, 1, 1.5, NaN] as unknown as number[]) expect(() => aggregate([], k)).toThrow(AnalyticsPolicyError);
  });
  it('counts distinct customers and sums exact money per cell', () => {
    const r = aggregate([...many('A', 3), f('A0', 'A', '0.001')], 3);
    expect(r).toEqual({ cells: [{ key: 'A', customers: 3, totalMilli: 7501n }], withheld: false });
  });
  it('output never contains a customer id', () => {
    expect(JSON.stringify(aggregate(many('A', 5, 'secret-cust'), 3).cells, (_, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('secret-cust');
  });
  it('folds small cells into other and keeps big ones', () => {
    const r = aggregate([...many('A', 5), ...many('B', 1), ...many('C', 2), ...many('D', 2)], 3);
    expect(r.cells.map((c) => c.key)).toEqual(['A', 'other']);
    expect(r.cells.find((c) => c.key === 'other')).toMatchObject({ customers: 5, totalMilli: 12500n });
  });
  it('defeats differencing: one small cell alone is merged with the smallest visible cell', () => {
    const r = aggregate([...many('A', 10), ...many('B', 4), ...many('S', 1)], 3);
    // S (1) is below k; other (1) is still below k, so the smallest visible cell (B, 4) is folded in: other = 5.
    expect(r.cells.map((c) => [c.key, c.customers])).toEqual([['A', 10], ['other', 5]]);
  });
  it('withholds everything when the result cannot reach the threshold', () => {
    expect(aggregate([f('a', 'X'), f('b', 'Y')], 3)).toEqual({ cells: [], withheld: true });
    expect(aggregate([], 3)).toEqual({ cells: [], withheld: false });
  });
  it('counts a customer once per cell even with many purchases, and across cells in other', () => {
    const r = aggregate([f('a', 'X'), f('a', 'X'), f('a', 'X'), f('b', 'X')], 2);
    expect(r.cells).toEqual([{ key: 'X', customers: 2, totalMilli: 4000n }]);
  });
  it('rejects the reserved other key and invalid money', () => {
    expect(() => aggregate([f('a', 'other')], 2)).toThrow(AnalyticsPolicyError);
    expect(() => aggregate([f('a', 'X', '1.2345')], 2)).toThrow();
  });
  it('is exact beyond float precision', () => {
    const r = aggregate([f('a', 'X', '999999999999.999'), f('b', 'X', '0.001')], 2);
    expect(r.cells[0]!.totalMilli).toBe(1000000000000000n);
  });
});
