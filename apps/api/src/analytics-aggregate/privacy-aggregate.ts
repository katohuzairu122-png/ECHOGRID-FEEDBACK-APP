/**
 * CCP-15 — privacy-preserving analytics aggregation (pure; no I/O, clock or database).
 *
 * Groups purchase facts by a dimension and reports distinct-customer counts and exact money totals (integer thousandths, bigint).
 * Output never contains a customer identifier. Small cells are protected against both direct reading and differencing:
 *  - a cell with fewer than `minCellSize` distinct customers is folded into an 'other' bucket;
 *  - if 'other' is still below the threshold, the smallest visible cell is folded into it until it meets the threshold;
 *  - if the whole result cannot reach the threshold it is withheld entirely.
 * `minCellSize` has no default: the caller (an approved privacy policy) must supply it, and it must be at least 2.
 */
import { toMilli } from '../loyalty/money-storage';

export interface AnalyticsFact { readonly customerId: string; readonly dimension: string; readonly amount: string }

export interface AggregateCell { readonly key: string; readonly customers: number; readonly totalMilli: bigint }

export interface AggregateResult { readonly cells: readonly AggregateCell[]; readonly withheld: boolean }

export class AnalyticsPolicyError extends Error {}

export const OTHER_KEY = 'other';

export function aggregate(facts: readonly AnalyticsFact[], minCellSize: number): AggregateResult {
  if (!Number.isInteger(minCellSize) || minCellSize < 2) throw new AnalyticsPolicyError('minCellSize must be an integer of at least 2 and is required');

  const groups = new Map<string, { customers: Set<string>; total: bigint }>();
  for (const f of facts) {
    if (f.dimension === OTHER_KEY) throw new AnalyticsPolicyError(`dimension value '${OTHER_KEY}' is reserved`);
    const g = groups.get(f.dimension) ?? { customers: new Set<string>(), total: 0n };
    g.customers.add(f.customerId);
    g.total += toMilli(f.amount);
    groups.set(f.dimension, g);
  }

  let visible: { key: string; customerSet: Set<string>; total: bigint }[] = [];
  const other = { customerSet: new Set<string>(), total: 0n, used: false };
  for (const [key, g] of groups) {
    if (g.customers.size >= minCellSize) visible.push({ key, customerSet: g.customers, total: g.total });
    else { g.customers.forEach((c) => other.customerSet.add(c)); other.total += g.total; other.used = true; }
  }
  // Fold the smallest visible cell into 'other' until 'other' is safe (or nothing is left to fold).
  visible.sort((a, b) => a.customerSet.size - b.customerSet.size || a.key.localeCompare(b.key));
  while (other.used && other.customerSet.size < minCellSize && visible.length > 0) {
    const smallest = visible.shift()!;
    smallest.customerSet.forEach((c) => other.customerSet.add(c));
    other.total += smallest.total;
  }
  if (other.used && other.customerSet.size < minCellSize) return { cells: [], withheld: true };

  const cells: AggregateCell[] = visible
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((v) => ({ key: v.key, customers: v.customerSet.size, totalMilli: v.total }));
  if (other.used) cells.push({ key: OTHER_KEY, customers: other.customerSet.size, totalMilli: other.total });
  return { cells, withheld: false };
}
