/**
 * CCP-07: configurable RFM (recency, frequency, monetary value) intelligence.
 *
 * Pure and deterministic: no database, clock or I/O. It classifies customers from authoritative PURCHASE facts only. A QR scan is not a
 * purchase and has no representation here; refunded and reversed purchases are excluded; nothing is classified without an explicit, validated
 * business configuration (there are no built-in thresholds), so an unconfigured business gets `unclassified` for everyone.
 * Money is exact: amounts are parsed to integer thousandths (KWD precision) and never pass through floating point.
 */

export const RFM_SEGMENTS = [
  'champions',
  'loyal',
  'growing',
  'new',
  'needs_attention',
  'at_risk',
  'inactive',
  'lost',
  'unclassified',
] as const;
export type RfmSegment = (typeof RFM_SEGMENTS)[number];

export type PaymentStatus = 'confirmed' | 'refunded' | 'reversed';

/** One purchase of one customer. `amount` is a decimal string with at most three decimals, as stored. */
export interface PurchaseFact {
  occurredAt: Date;
  amount: string;
  paymentStatus: PaymentStatus;
}

export interface ScoreRange { min?: number; max?: number }

export interface SegmentRule {
  segment: Exclude<RfmSegment, 'unclassified'>;
  recency?: ScoreRange;
  frequency?: ScoreRange;
  monetary?: ScoreRange;
  /** Matches only customers whose first counted purchase is at most this many days old. */
  firstPurchaseWithinDays?: number;
}

export interface RfmConfig {
  version: number;
  /** Optional look-back window; purchases older than this many days before `asOf` are not counted. */
  lookbackDays?: number;
  /** Strictly ascending upper bounds, in days since the last purchase. n bounds give scores n+1 (most recent) down to 1. */
  recencyDayBounds: number[];
  /** Strictly ascending lower bounds, in purchase counts. n bounds give scores 1 (below the first) up to n+1. */
  frequencyBounds: number[];
  /** Strictly ascending lower bounds, as exact decimal strings. n bounds give scores 1 up to n+1. */
  monetaryBounds: string[];
  /** Evaluated in order; the first rule that matches decides the segment. No match means `unclassified`. */
  rules: SegmentRule[];
}

export interface RfmResult {
  recencyDays: number | null;
  frequency: number;
  /** Exact integer thousandths. */
  monetaryMinor: bigint;
  scores: { recency: number; frequency: number; monetary: number } | null;
  segment: RfmSegment;
  /** Index of the deciding rule, or null. */
  ruleIndex: number | null;
}

const DAY_MS = 86_400_000;
const MONEY = /^\d{1,12}(?:\.\d{1,3})?$/;

export class RfmConfigError extends Error {}

export function parseMinor(amount: string): bigint {
  if (!MONEY.test(amount)) throw new RfmConfigError(`Not an exact amount with at most three decimals: ${amount}`);
  const [whole, frac = ''] = amount.split('.');
  return BigInt(whole!) * 1000n + BigInt(frac.padEnd(3, '0'));
}

function ascending(values: number[], label: string, strictlyPositive: boolean): void {
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i]!;
    if (!Number.isInteger(v) || v < (strictlyPositive ? 1 : 0)) throw new RfmConfigError(`${label} must hold whole numbers >= ${strictlyPositive ? 1 : 0}`);
    if (i > 0 && v <= values[i - 1]!) throw new RfmConfigError(`${label} must be strictly ascending`);
  }
}

function checkRange(range: ScoreRange | undefined, max: number, label: string): void {
  if (!range) return;
  const { min, max: hi } = range;
  for (const v of [min, hi]) {
    if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > max)) throw new RfmConfigError(`${label} must be a whole score between 1 and ${max}`);
  }
  if (min !== undefined && hi !== undefined && min > hi) throw new RfmConfigError(`${label} has min above max`);
}

/** Validates a configuration. Throws RfmConfigError; a valid configuration is safe to evaluate. */
export function validateRfmConfig(config: RfmConfig): void {
  if (!Number.isInteger(config.version) || config.version < 1) throw new RfmConfigError('version must be a positive whole number');
  if (config.lookbackDays !== undefined && (!Number.isInteger(config.lookbackDays) || config.lookbackDays < 1)) throw new RfmConfigError('lookbackDays must be a positive whole number');
  if (config.recencyDayBounds.length === 0 || config.frequencyBounds.length === 0 || config.monetaryBounds.length === 0) {
    throw new RfmConfigError('every dimension needs at least one bound; thresholds are never assumed');
  }
  ascending(config.recencyDayBounds, 'recencyDayBounds', false);
  ascending(config.frequencyBounds, 'frequencyBounds', true);
  const money = config.monetaryBounds.map(parseMinor);
  money.forEach((m, i) => { if (m <= 0n || (i > 0 && m <= money[i - 1]!)) throw new RfmConfigError('monetaryBounds must be positive and strictly ascending'); });
  const rMax = config.recencyDayBounds.length + 1;
  const fMax = config.frequencyBounds.length + 1;
  const mMax = config.monetaryBounds.length + 1;
  if (config.rules.length === 0) throw new RfmConfigError('at least one segment rule is required');
  config.rules.forEach((rule, i) => {
    if (!(RFM_SEGMENTS as readonly string[]).includes(rule.segment) || (rule.segment as string) === 'unclassified') throw new RfmConfigError(`rule ${i}: unknown segment`);
    checkRange(rule.recency, rMax, `rule ${i} recency`);
    checkRange(rule.frequency, fMax, `rule ${i} frequency`);
    checkRange(rule.monetary, mMax, `rule ${i} monetary`);
    if (rule.firstPurchaseWithinDays !== undefined && (!Number.isInteger(rule.firstPurchaseWithinDays) || rule.firstPurchaseWithinDays < 0)) {
      throw new RfmConfigError(`rule ${i}: firstPurchaseWithinDays must be a whole number >= 0`);
    }
    if (!rule.recency && !rule.frequency && !rule.monetary && rule.firstPurchaseWithinDays === undefined) {
      throw new RfmConfigError(`rule ${i}: a rule with no condition would match everyone`);
    }
  });
}

function inRange(score: number, range: ScoreRange | undefined): boolean {
  return !range || ((range.min === undefined || score >= range.min) && (range.max === undefined || score <= range.max));
}

/** Classifies one customer. `asOf` is supplied by the caller so results are reproducible. */
export function classifyCustomer(purchases: readonly PurchaseFact[], asOf: Date, config: RfmConfig): RfmResult {
  const from = config.lookbackDays === undefined ? null : asOf.getTime() - config.lookbackDays * DAY_MS;
  let last = -Infinity;
  let first = Infinity;
  let frequency = 0;
  let monetaryMinor = 0n;
  for (const p of purchases) {
    if (p.paymentStatus !== 'confirmed') continue; // reversed and refunded purchases are not evidence of value
    const t = p.occurredAt.getTime();
    if (t > asOf.getTime() || (from !== null && t < from)) continue;
    frequency += 1;
    monetaryMinor += parseMinor(p.amount);
    if (t > last) last = t;
    if (t < first) first = t;
  }
  if (frequency === 0) return { recencyDays: null, frequency: 0, monetaryMinor: 0n, scores: null, segment: 'unclassified', ruleIndex: null };

  const recencyDays = Math.floor((asOf.getTime() - last) / DAY_MS);
  const rBounds = config.recencyDayBounds;
  let recency = 1;
  for (let i = 0; i < rBounds.length; i += 1) if (recencyDays <= rBounds[i]!) { recency = rBounds.length + 1 - i; break; }
  let freqScore = 1;
  config.frequencyBounds.forEach((b, i) => { if (frequency >= b) freqScore = i + 2; });
  let monScore = 1;
  config.monetaryBounds.forEach((b, i) => { if (monetaryMinor >= parseMinor(b)) monScore = i + 2; });
  const scores = { recency, frequency: freqScore, monetary: monScore };
  const firstAgeDays = Math.floor((asOf.getTime() - first) / DAY_MS);

  const ruleIndex = config.rules.findIndex((rule) =>
    inRange(scores.recency, rule.recency) && inRange(scores.frequency, rule.frequency) && inRange(scores.monetary, rule.monetary) &&
    (rule.firstPurchaseWithinDays === undefined || firstAgeDays <= rule.firstPurchaseWithinDays));
  return { recencyDays, frequency, monetaryMinor, scores, segment: ruleIndex === -1 ? 'unclassified' : config.rules[ruleIndex]!.segment, ruleIndex: ruleIndex === -1 ? null : ruleIndex };
}

export interface CustomerPurchases { customerId: string; purchases: readonly PurchaseFact[] }

/** Segment distribution for a preview or a recalculation. Validates the configuration first. */
export function segmentDistribution(customers: readonly CustomerPurchases[], asOf: Date, config: RfmConfig): Record<RfmSegment, number> {
  validateRfmConfig(config);
  const counts = Object.fromEntries(RFM_SEGMENTS.map((s) => [s, 0])) as Record<RfmSegment, number>;
  for (const c of customers) counts[classifyCustomer(c.purchases, asOf, config).segment] += 1;
  return counts;
}

export interface SegmentChange { customerId: string; from: RfmSegment; to: RfmSegment }

/** Historical change between two recalculations. Customers new to the later run count as from `unclassified`. */
export function diffSegments(previous: ReadonlyMap<string, RfmSegment>, next: ReadonlyMap<string, RfmSegment>): SegmentChange[] {
  const changes: SegmentChange[] = [];
  for (const [customerId, to] of next) {
    const from = previous.get(customerId) ?? 'unclassified';
    if (from !== to) changes.push({ customerId, from, to });
  }
  return changes;
}
