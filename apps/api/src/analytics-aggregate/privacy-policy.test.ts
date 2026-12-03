import { describe, expect, it } from 'vitest';
import { aggregate, AnalyticsPolicyError, type AnalyticsFact } from './privacy-aggregate';
import { MAX_TOP_CONTRIBUTOR_SHARE_PERCENT, MIN_CELL_SIZE_BY_AUDIENCE, PRIVACY_AUDIENCES, aggregateForAudience, minCellSizeFor, type PrivacyAudience } from './privacy-policy';

const f = (customerId: string, dimension: string, amount = '1.000'): AnalyticsFact => ({ customerId, dimension, amount });
const many = (dim: string, n: number, amount = '2.000', prefix = dim) => Array.from({ length: n }, (_, i) => f(`${prefix}${i}`, dim, amount));
const keys = (r: ReturnType<typeof aggregate>): string[] => r.cells.map((c) => c.key);

describe('CCP-OD-07 audience thresholds', () => {
  it('are exactly 5, 10 and 20 and cannot be mutated', () => {
    expect(MIN_CELL_SIZE_BY_AUDIENCE).toEqual({ internal: 5, cross_business_research: 10, public: 20 });
    expect(Object.isFrozen(MIN_CELL_SIZE_BY_AUDIENCE)).toBe(true);
    expect(PRIVACY_AUDIENCES).toEqual(['internal', 'cross_business_research', 'public']);
    expect(MAX_TOP_CONTRIBUTOR_SHARE_PERCENT).toBe(80);
  });
  it('refuses an unknown audience instead of defaulting', () => {
    expect(() => minCellSizeFor('partners' as PrivacyAudience)).toThrow(AnalyticsPolicyError);
    expect(() => aggregateForAudience([], undefined as unknown as PrivacyAudience)).toThrow(AnalyticsPolicyError);
  });
  it.each([['internal', 5], ['cross_business_research', 10], ['public', 20]] as const)('%s: a cell of %i-1 customers is suppressed, %i is published', (audience, n) => {
    // A second, large cell keeps the folded 'other' bucket publishable so the boundary of the first cell is what is tested.
    const big = many('BIG', n + 30, '2.000', 'g');
    const below = aggregateForAudience([...big, ...many('X', n - 1)], audience);
    expect(keys(below)).not.toContain('X');
    const exact = aggregateForAudience([...big, ...many('X', n)], audience);
    expect(keys(exact)).toContain('X');
    expect(exact.cells.find((c) => c.key === 'X')?.customers).toBe(n);
  });
  it('a result that cannot reach the audience minimum is withheld, not published small', () => {
    for (const a of PRIVACY_AUDIENCES) expect(aggregateForAudience([...many('A', minCellSizeFor(a) - 1)], a)).toEqual({ cells: [], withheld: true });
  });
  it('lets a caller raise the minimum but never lower it', () => {
    expect(() => aggregateForAudience(many('A', 30), 'public', 19)).toThrow(AnalyticsPolicyError);
    expect(() => aggregateForAudience(many('A', 30), 'internal', 4)).toThrow(AnalyticsPolicyError);
    expect(() => aggregateForAudience(many('A', 30), 'internal', 5.5)).toThrow(AnalyticsPolicyError);
    expect(aggregateForAudience(many('A', 30), 'internal', 25).cells).toHaveLength(1);
    expect(aggregateForAudience(many('A', 24), 'internal', 25)).toEqual({ cells: [], withheld: true });
  });
  it('the same data is published to the business but folded for research and public', () => {
    const data = [...many('A', 12), ...many('B', 6)];
    expect(keys(aggregateForAudience(data, 'internal'))).toEqual(['A', 'B']);
    // research needs 10: B (6) folds into other (6 < 10) so other absorbs A and everything merges into one cell.
    expect(aggregateForAudience(data, 'cross_business_research').cells.map((c) => [c.key, c.customers])).toEqual([['other', 18]]);
    expect(aggregateForAudience(data, 'public')).toEqual({ cells: [], withheld: true });
  });
  it('never exposes a customer id', () => {
    expect(JSON.stringify(aggregateForAudience(many('A', 30, '2.000', 'secret-id'), 'public').cells, (_, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('secret-id');
  });
});

describe('CCP-OD-07 inference protection', () => {
  it('suppresses a cell dominated by one customer even when it has enough customers', () => {
    // Two cells of 5 customers each, one customer supplying ~96% of the money. Alone, each would reveal a customer's spend;
    // together (two different whales) the 'other' bucket is safe, and the large healthy cell stays visible.
    const d1 = [f('whale1', 'D1', '1000.000'), ...Array.from({ length: 4 }, (_, i) => f(`s${i}`, 'D1', '10.000'))];
    const d2 = [f('whale2', 'D2', '1000.000'), ...Array.from({ length: 4 }, (_, i) => f(`t${i}`, 'D2', '10.000'))];
    const r = aggregate([...d1, ...d2, ...many('OK', 30, '5.000', 'ok')], 5, { maxTopSharePercent: 80 });
    expect(keys(r)).toEqual(['OK', 'other']);
    expect(r.cells.find((c) => c.key === 'other')?.customers).toBe(10);
  });
  it('OD-08: suppresses a cell AT the 80% threshold and publishes one just below it', () => {
    const at = [f('a', 'E', '80.000'), ...Array.from({ length: 4 }, (_, i) => f(`b${i}`, 'E', '5.000'))]; // 80 of 100 = exactly 80%
    expect(aggregate(at, 5, { maxTopSharePercent: 80 })).toEqual({ cells: [], withheld: true });
    const below = [f('a', 'E', '79.999'), ...Array.from({ length: 4 }, (_, i) => f(`b${i}`, 'E', '5.000'))];
    expect(keys(aggregate(below, 5, { maxTopSharePercent: 80 }))).toEqual(['E']);
    const above = [f('a', 'E', '80.001'), ...Array.from({ length: 4 }, (_, i) => f(`b${i}`, 'E', '5.000'))];
    expect(aggregate(above, 5, { maxTopSharePercent: 80 })).toEqual({ cells: [], withheld: true });
  });
  it('a dominance-suppressed cell and the other bucket cannot be recovered by subtraction: other must itself be safe', () => {
    const dominated = [f('whale', 'D', '1000.000'), ...Array.from({ length: 4 }, (_, i) => f(`s${i}`, 'D', '1.000'))];
    // other would be exactly the dominated cell, which is itself dominated, so there is nothing safe to publish for it.
    expect(aggregate(dominated, 5, { maxTopSharePercent: 80 })).toEqual({ cells: [], withheld: true });
  });
  it('folds the smallest safe cell into other until other is safe (differencing)', () => {
    const r = aggregate([...many('A', 20), ...many('B', 6), ...many('S', 1)], 5, { maxTopSharePercent: 80 });
    expect(r.cells.map((c) => [c.key, c.customers])).toEqual([['A', 20], ['other', 7]]);
  });
  it('counts a customer once across folded cells', () => {
    const rows = [f('c', 'P', '30.000'), f('c', 'Q', '30.000'), f('d', 'P', '5.000'), f('e', 'Q', '5.000'), f('g', 'R', '5.000'), f('h', 'R', '5.000'), f('i', 'R', '5.000')];
    const r = aggregate([...rows, ...many('OK', 30, '9.000', 'ok')], 5, { maxTopSharePercent: 80 });
    expect(r.cells.find((c) => c.key === 'other')?.customers).toBe(6);
    expect(keys(r)).toContain('OK');
  });
  it('sums one customer\'s spend across folded cells for the dominance test', () => {
    // c supplies 120 of 145 (83%) once the folded cells are combined, so other is unsafe and absorbs the visible cell.
    const rows = [f('c', 'P', '60.000'), f('c', 'Q', '60.000'), f('d', 'P', '5.000'), f('e', 'Q', '5.000'), f('g', 'R', '5.000'), f('h', 'R', '5.000'), f('i', 'R', '5.000')];
    const r = aggregate([...rows, ...many('OK', 30, '9.000', 'ok')], 5, { maxTopSharePercent: 80 });
    expect(keys(r)).toEqual(['other']);
    expect(r.cells[0]?.customers).toBe(36);
  });
  it('validates the share and is a no-op when absent (existing behaviour)', () => {
    for (const bad of [0, 100, 50.5, -1]) expect(() => aggregate(many('A', 5), 5, { maxTopSharePercent: bad })).toThrow(AnalyticsPolicyError);
    const dominated = [f('whale', 'D', '1000.000'), ...Array.from({ length: 4 }, (_, i) => f(`s${i}`, 'D', '1.000'))];
    expect(keys(aggregate(dominated, 5))).toEqual(['D']);
  });
  it('is exact beyond float precision', () => {
    const r = aggregate([f('a', 'X', '999999999999.999'), ...Array.from({ length: 4 }, (_, i) => f(`b${i}`, 'X', '0.001'))], 5);
    expect(r.cells[0]?.totalMilli).toBe(999_999_999_999_999n + 4n);
  });
});

describe('CCP-OD-07 wiring', () => {
  it('the CRM analytics route takes its threshold from the policy, not a literal', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(`${process.cwd()}/src/analytics-aggregate/loyalty-analytics.routes.ts`, 'utf8');
    expect(src).toContain("minCellSizeFor('internal')");
    expect(src).toContain('MAX_TOP_CONTRIBUTOR_SHARE_PERCENT');
    expect(src).not.toMatch(/MIN_CELL_SIZE\s*=\s*\d/);
  });
});
