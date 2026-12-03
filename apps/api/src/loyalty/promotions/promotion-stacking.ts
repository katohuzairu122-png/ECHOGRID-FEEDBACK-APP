import type { OverlayPolicy } from '../overlays/overlay-guard';
import { selectPromotions } from './promotion-selection';
import { simulatePromotion, type PromotionDefinition, type PromotionSample } from './promotion';

/**
 * CONT-13: explicit promotion stacking and deterministic conflict detection (PURE: no clock, database, environment or randomness).
 *
 * CCP-OD-02: promotions do not stack by default. The configuration is EXPLICIT per pair: 'stack' (both may award) or 'exclusive'. Any eligible pair that is not
 * explicitly 'stack' (exclusive or undefined) is resolved by `selectPromotions`: the highest comparable benefit wins, ties break on the lowest id, and the
 * suppressed lower benefit is reported in `conflicts`/`refused`, never silently dropped. Benefits are non-negative whole points only (non-financial).
 * The overlay engine still owns every per-promotion boundary (`checkOverlay` through `simulatePromotion`); nothing is duplicated here.
 */
export type StackRelation = 'stack' | 'exclusive';
export interface StackRule { a: string; b: string; relation: StackRelation }
export interface StackingConfig { version: number; rules: readonly StackRule[] }

export type ConfigIssue = 'EMPTY_ID' | 'SELF_PAIR' | 'DUPLICATE_PAIR' | 'CONTRADICTORY_PAIR' | 'INVALID_VERSION' | 'UNKNOWN_RELATION';

const pairKey = (a: string, b: string): string => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Validates a configuration. A pair stated twice (even identically) is rejected so the stored rule set is unambiguous. */
export function validateStackingConfig(config: StackingConfig): ConfigIssue[] {
  const issues = new Set<ConfigIssue>();
  if (!Number.isSafeInteger(config.version) || config.version < 1) issues.add('INVALID_VERSION');
  const seen = new Map<string, StackRelation>();
  for (const r of config.rules) {
    if (!r.a || !r.b) { issues.add('EMPTY_ID'); continue; }
    if (r.a === r.b) { issues.add('SELF_PAIR'); continue; }
    if (r.relation !== 'stack' && r.relation !== 'exclusive') { issues.add('UNKNOWN_RELATION'); continue; }
    const k = pairKey(r.a, r.b);
    const prior = seen.get(k);
    if (prior !== undefined) issues.add(prior === r.relation ? 'DUPLICATE_PAIR' : 'CONTRADICTORY_PAIR');
    else seen.set(k, r.relation);
  }
  return [...issues].sort();
}

export type PairStatus = 'stack' | 'exclusive' | 'undefined';
export function relationOf(config: StackingConfig, a: string, b: string): PairStatus {
  const hit = config.rules.find((r) => pairKey(r.a, r.b) === pairKey(a, b));
  return hit ? hit.relation : 'undefined';
}

export interface PromotionEntry { id: string; definition: PromotionDefinition }
export interface PromotionConflict { a: string; b: string; reason: 'EXCLUSIVE' | 'STACKING_UNDEFINED' }

const startMs = (d: PromotionDefinition): number => Date.parse(d.startsAt);
const endMs = (d: PromotionDefinition): number => (d.endsAt === null ? Number.POSITIVE_INFINITY : Date.parse(d.endsAt));

/**
 * Configuration-time check: every pair of promotions whose active periods overlap needs an explicit relation. Returns the pairs that do not have
 * a usable one ('STACKING_UNDEFINED'), in a stable order. 'exclusive' pairs are reported too ('EXCLUSIVE') so the screen can show them, but only
 * undefined pairs block activation.
 */
export function detectConflicts(promotions: readonly PromotionEntry[], config: StackingConfig): PromotionConflict[] {
  const sorted = [...promotions].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const out: PromotionConflict[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const p = sorted[i]!; const q = sorted[j]!;
      const overlap = startMs(p.definition) < endMs(q.definition) && startMs(q.definition) < endMs(p.definition);
      if (!overlap) continue;
      const rel = relationOf(config, p.id, q.id);
      if (rel === 'undefined') out.push({ a: p.id, b: q.id, reason: 'STACKING_UNDEFINED' });
      else if (rel === 'exclusive') out.push({ a: p.id, b: q.id, reason: 'EXCLUSIVE' });
    }
  }
  return out;
}

export interface StackSample extends Omit<PromotionSample, 'customerAwardsInPeriod' | 'spentPoints' | 'awardKey'> {
  /** Per promotion id: awards this customer already has from it, points already spent, and the deterministic award key. */
  perPromotion: Readonly<Record<string, { customerAwardsInPeriod: number; spentPoints: number; awardKey: string }>>;
}

export interface StackEvaluation {
  /** Promotions that award together, each with its bonus: the highest comparable benefit among non-stackable ones, plus any explicitly configured stacks. */
  awards: { id: string; points: number }[];
  /** Individually ineligible promotions and why (the overlay engine's reason, or a calculation note). */
  refused: { id: string; reason: string }[];
  /** Pairs that could not both award; the lower benefit was suppressed (reported, not silent). */
  conflicts: PromotionConflict[];
  totalPoints: number;
  policyVersion: number;
  configVersion: number;
}

/**
 * Deterministic evaluation for one purchase. Order of the input never matters (ids are sorted). Eligible = passes the overlay engine under the
 * supplied policy and would award more than zero. If any two eligible promotions are not explicitly 'stack', the whole conflicting set awards
 * nothing. Fails closed on an invalid configuration.
 */
export function evaluateStack(promotions: readonly PromotionEntry[], config: StackingConfig, policy: OverlayPolicy, sample: StackSample): StackEvaluation {
  const base = { awards: [], refused: [] as { id: string; reason: string }[], conflicts: [] as PromotionConflict[], totalPoints: 0, policyVersion: policy.version, configVersion: config.version };
  if (validateStackingConfig(config).length > 0) return { ...base, refused: promotions.map((p) => ({ id: p.id, reason: 'INVALID_STACKING_CONFIG' })) };

  const sorted = [...promotions].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const eligible: { entry: PromotionEntry; points: number }[] = [];
  const refused = base.refused;
  for (const entry of sorted) {
    const per = sample.perPromotion[entry.id];
    if (!per) { refused.push({ id: entry.id, reason: 'NO_SAMPLE_FOR_PROMOTION' }); continue; }
    const sim = simulatePromotion(entry.definition, { ...sample, customerAwardsInPeriod: per.customerAwardsInPeriod, spentPoints: per.spentPoints, awardKey: per.awardKey }, policy);
    if (!sim.live.ok) { refused.push({ id: entry.id, reason: sim.live.reason }); continue; }
    if (sim.wouldAward <= 0) { refused.push({ id: entry.id, reason: sim.notes[0] ?? 'NO_BONUS' }); continue; }
    eligible.push({ entry, points: sim.wouldAward });
  }

  // CCP-OD-02: non-stacking by default; an explicit 'stack' rule is the only way two promotions award together. Otherwise the highest benefit wins.
  const stackable = new Set(config.rules.filter((r) => r.relation === 'stack').map((r) => pairKey(r.a, r.b)));
  const sel = selectPromotions(eligible.map((e) => ({ id: e.entry.id, points: e.points })), (x, y) => stackable.has(pairKey(x, y)));
  const conflicts: PromotionConflict[] = sel.suppressed.map((s) => {
    const [a, b] = s.id < s.beatenBy ? [s.id, s.beatenBy] : [s.beatenBy, s.id];
    return { a, b, reason: relationOf(config, a, b) === 'exclusive' ? 'EXCLUSIVE' as const : 'STACKING_UNDEFINED' as const };
  });
  for (const s of sel.suppressed) refused.push({ id: s.id, reason: s.reason });
  const awards = sel.selected.map((e) => ({ id: e.id, points: e.points }));
  return { ...base, refused, conflicts, awards, totalPoints: awards.reduce((t, a) => t + a.points, 0) };
}
