import { z } from 'zod';
import { toMilli } from '../overlays/exact-decimal';
import { checkOverlay, type OverlayCandidate, type OverlayDecision, type OverlayPolicy } from '../overlays/overlay-guard';

/**
 * CONT-05: promotion definitions and a DRY-RUN evaluator, built ON the LPC-12/13 overlay boundaries (nothing is duplicated: every eligibility
 * boundary the overlay engine owns is still decided by `checkOverlay`). PURE: no clock, database, environment or randomness; money is exact
 * (integer thousandths), points are whole numbers.
 *
 * What this deliberately does NOT do: award anything. Stacking, winner selection, caps/budgets as policy and whether a promotion applies on top
 * of or instead of a programme's own earning are Owner decisions (overlay policy still `unapproved`), so the LIVE decision returned here is always
 * the overlay engine's verdict under the policy it is given, which is `UNAPPROVED_POLICY` everywhere in this codebase until the Owner approves one.
 * `wouldAward` is a calculation for a preview screen, never an instruction to award.
 *
 * Budget unit: for these point-based kinds `budget` and `spent` are POINTS (whole numbers as text), and `awardValue` is the points this award adds.
 */
export const PROMOTION_KINDS = ['points_multiplier', 'fixed_bonus'] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

/** The only policy this codebase ships: it refuses every award. An approved policy is an Owner decision and arrives in a later, separate block. */
export const UNAPPROVED_POLICY: OverlayPolicy = { version: 0, status: 'unapproved' };

const decimal = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/, 'A plain decimal with at most three decimal places.');
const iso = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s)), 'An ISO date-time.');
const base = {
  name: z.string().trim().min(1).max(80),
  startsAt: iso,
  endsAt: iso.nullable(),
  minPurchase: decimal.nullable(),
  /** Maximum awards per customer from this promotion; null = none stated (never defaulted). */
  customerCap: z.number().int().min(1).max(1000).nullable(),
  /** Total points this promotion may award across all customers; null = none stated. */
  budgetPoints: z.number().int().min(1).max(1_000_000_000).nullable(),
  /** CCP-OD-02: ids of promotions this one may stack with. Default none (non-stacking); stacking applies when either promotion names the other (a definition is immutable once active). */
  stacksWith: z.array(z.string().uuid()).max(20).default([]),
};
const definitionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('points_multiplier'), multiplier: decimal }),
  z.strictObject({ ...base, kind: z.literal('fixed_bonus'), bonusPoints: z.number().int().min(1).max(1_000_000) }),
]);
export type PromotionDefinition = z.infer<typeof definitionSchema>;

export type ParsedPromotion = { ok: true; definition: PromotionDefinition } | { ok: false; errors: string[] };

export function parsePromotion(input: unknown): ParsedPromotion {
  const parsed = definitionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'definition'}: ${i.message}`) };
  const d = parsed.data;
  const errors: string[] = [];
  if (d.endsAt !== null && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) errors.push('endsAt: must be after startsAt.');
  if (d.kind === 'points_multiplier') {
    const m = toMilli(d.multiplier);
    if (m <= 1000n) errors.push('multiplier: must be greater than 1 (a multiplier of 1 or less awards nothing).');
    if (m > 10_000n) errors.push('multiplier: must be at most 10.');
  }
  return errors.length ? { ok: false, errors } : { ok: true, definition: d };
}

export type PromotionNote = 'BELOW_MINIMUM_PURCHASE' | 'NO_BONUS';

export interface PromotionSample {
  businessId: string;
  now: Date;
  /** The purchase amount, exact decimal text. */
  purchaseAmount: string;
  /** Points the programme's own earning gives for this purchase (supplied; this module never recomputes the earning engine). */
  basePoints: number;
  customerAwardsInPeriod: number;
  /** Points this promotion has already awarded, whole number. */
  spentPoints: number;
  existingAwardKeys: ReadonlySet<string>;
  awardKey: string;
}

export interface PromotionSimulation {
  /** The calculation only: extra points this promotion would add, before any overlay policy. Never an instruction to award. */
  wouldAward: number;
  notes: PromotionNote[];
  /** The overlay engine's verdict under the supplied policy; with UNAPPROVED_POLICY this is always a refusal. */
  live: OverlayDecision;
}

export function bonusFor(def: PromotionDefinition, basePoints: number): number {
  if (!Number.isSafeInteger(basePoints) || basePoints < 0) throw new Error('basePoints must be a non-negative whole number.');
  if (def.kind === 'fixed_bonus') return def.bonusPoints;
  const total = (BigInt(basePoints) * toMilli(def.multiplier)) / 1000n;
  return Number(total - BigInt(basePoints));
}

export function simulatePromotion(def: PromotionDefinition, sample: PromotionSample, policy: OverlayPolicy = UNAPPROVED_POLICY): PromotionSimulation {
  const notes: PromotionNote[] = [];
  let wouldAward = bonusFor(def, sample.basePoints);
  if (def.minPurchase !== null && toMilli(sample.purchaseAmount) < toMilli(def.minPurchase)) {
    notes.push('BELOW_MINIMUM_PURCHASE');
    wouldAward = 0;
  }
  if (wouldAward === 0 && notes.length === 0) notes.push('NO_BONUS');
  const candidate: OverlayCandidate = {
    id: 'preview',
    kind: def.kind,
    businessId: sample.businessId,
    startsAt: new Date(def.startsAt),
    endsAt: def.endsAt === null ? null : new Date(def.endsAt),
    customerCap: def.customerCap,
    budget: def.budgetPoints === null ? null : String(def.budgetPoints),
    spent: String(sample.spentPoints),
    awardValue: String(wouldAward),
    awardKey: sample.awardKey,
  };
  return { wouldAward, notes, live: checkOverlay(policy, candidate, { businessId: sample.businessId, now: sample.now, customerAwardsInPeriod: sample.customerAwardsInPeriod, existingAwardKeys: sample.existingAwardKeys }) };
}
