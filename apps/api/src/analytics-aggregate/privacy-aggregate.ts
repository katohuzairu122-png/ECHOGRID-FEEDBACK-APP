/**
 * CCP-15 — privacy-preserving analytics aggregation (pure; no I/O, clock or database).
 *
 * Groups purchase facts by a dimension and reports distinct-customer counts and exact money totals (integer thousandths, bigint).
 * Output never contains a customer identifier. Small cells are protected against both direct reading and differencing:
 *  - a cell with fewer than `minCellSize` distinct customers is folded into an 'other' bucket;
 *  - if 'other' is still below the threshold, the smallest visible cell is folded into it until it meets the threshold;
 *  - if the whole result cannot reach the threshold it is withheld entirely.
 * `minCellSize` has no default: the caller (an approved privacy policy) must supply it, and it must be at least 2.
 *
 * CCP-OD-07 inference protection (optional `maxTopSharePercent`): a cell whose single largest contributor supplies that share or more of the cell's money (OD-08: suppression AT or above the threshold) is treated
 * exactly like a too-small cell (folded into 'other'), because publishing it would reveal that one customer's spend. The 'other' bucket must pass the same test, and
 * the whole result is withheld when it cannot. Both rules are applied to the SAME cell set, so suppression is complementary: no suppressed cell can be recovered by
 * subtracting the published ones from anything this module returns.
 */
import { toMilli } from '../loyalty/money-storage';

export interface AnalyticsFact { readonly customerId: string; readonly dimension: string; readonly amount: string }

export interface AggregateCell { readonly key: string; readonly customers: number; readonly totalMilli: bigint }

export interface AggregateResult { readonly cells: readonly AggregateCell[]; readonly withheld: boolean }

export class AnalyticsPolicyError extends Error {}

export const OTHER_KEY = 'other';

export interface AggregateOptions {
  /** Dominance threshold (whole percent, 1-99): a cell is suppressed when one customer supplies this share of its money or more. Absent = no dominance rule. */
  readonly maxTopSharePercent?: number | undefined;
}

type Spend = Map<string, bigint>;
const addSpend = (into: Spend, from: Spend): void => { for (const [c, v] of from) into.set(c, (into.get(c) ?? 0n) + v); };
const sumSpend = (m: Spend): bigint => { let t = 0n; for (const v of m.values()) t += v; return t; };

/** A cell is publishable when it has enough distinct customers and (if a dominance rule applies) no customer supplies the threshold share or more of its money (strictly below the limit). */
function publishable(spend: Spend, total: bigint, minCellSize: number, maxTopSharePercent: number | undefined): boolean {
  if (spend.size < minCellSize) return false;
  if (maxTopSharePercent === undefined || total <= 0n) return true;
  let top = 0n;
  for (const v of spend.values()) if (v > top) top = v;
  return top * 100n < total * BigInt(maxTopSharePercent);
}

export function aggregate(facts: readonly AnalyticsFact[], minCellSize: number, options: AggregateOptions = {}): AggregateResult {
  if (!Number.isInteger(minCellSize) || minCellSize < 2) throw new AnalyticsPolicyError('minCellSize must be an integer of at least 2 and is required');
  const share = options.maxTopSharePercent;
  if (share !== undefined && (!Number.isInteger(share) || share < 1 || share > 99)) throw new AnalyticsPolicyError('maxTopSharePercent must be a whole number from 1 to 99');

  const groups = new Map<string, Spend>();
  for (const f of facts) {
    if (f.dimension === OTHER_KEY) throw new AnalyticsPolicyError(`dimension value '${OTHER_KEY}' is reserved`);
    const g = groups.get(f.dimension) ?? new Map<string, bigint>();
    g.set(f.customerId, (g.get(f.customerId) ?? 0n) + toMilli(f.amount));
    groups.set(f.dimension, g);
  }

  const visible: { key: string; spend: Spend; total: bigint }[] = [];
  const other: { spend: Spend; used: boolean } = { spend: new Map(), used: false };
  for (const [key, spend] of groups) {
    const total = sumSpend(spend);
    if (publishable(spend, total, minCellSize, share)) visible.push({ key, spend, total });
    else { addSpend(other.spend, spend); other.used = true; }
  }
  // Fold the smallest visible cell into 'other' until 'other' is safe (or nothing is left to fold).
  visible.sort((a, b) => a.spend.size - b.spend.size || a.key.localeCompare(b.key));
  while (other.used && !publishable(other.spend, sumSpend(other.spend), minCellSize, share) && visible.length > 0) {
    addSpend(other.spend, visible.shift()!.spend);
  }
  if (other.used && !publishable(other.spend, sumSpend(other.spend), minCellSize, share)) return { cells: [], withheld: true };

  const cells: AggregateCell[] = visible
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((v) => ({ key: v.key, customers: v.spend.size, totalMilli: v.total }));
  if (other.used) cells.push({ key: OTHER_KEY, customers: other.spend.size, totalMilli: sumSpend(other.spend) });
  return { cells, withheld: false };
}
