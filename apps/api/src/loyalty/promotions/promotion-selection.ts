/**
 * CCP-OD-02 (Owner ruling): promotion selection policy. PURE: no clock, database, environment or randomness.
 *
 * - Promotions do NOT stack by default.
 * - When eligible promotions cannot stack, the highest comparable benefit wins. Every benefit here is a non-negative whole number of points
 *   (like-for-like); anything else is refused, so a financial or non-comparable benefit can never be ranked against points.
 * - Ties break deterministically on the lowest promotion id, so input order never matters.
 * - Stacking happens only where it was explicitly configured (the caller's `canStack`, which a business manager sets) and only with every
 *   already-selected promotion, so no promotion is added on the strength of a single pair.
 * Budget, per-customer caps, expiry and duplicate awards are decided earlier by the overlay engine, so only genuinely eligible promotions reach here.
 */
export interface SelectionInput { readonly id: string; readonly points: number }
export interface Suppressed { readonly id: string; readonly reason: 'NOT_STACKABLE_LOWER_BENEFIT'; readonly beatenBy: string }
export interface Selection { /** New selections only (locked awards are not repeated). */ readonly selected: readonly SelectionInput[]; readonly suppressed: readonly Suppressed[] }

export class SelectionPolicyError extends Error {}

/**
 * `locked` are awards already recorded (and final) for this purchase. They are never revoked or re-ranked; a new candidate is added only if it may stack with
 * all of them, so re-evaluating a purchase can never let a lower benefit in after the winner was already awarded.
 */
export function selectPromotions(eligible: readonly SelectionInput[], canStack: (a: string, b: string) => boolean, locked: readonly SelectionInput[] = []): Selection {
  const seen = new Set<string>();
  for (const e of [...locked, ...eligible]) {
    if (!Number.isSafeInteger(e.points) || e.points <= 0) throw new SelectionPolicyError(`promotion ${e.id}: benefit must be a positive whole number of points`);
    if (seen.has(e.id)) throw new SelectionPolicyError(`promotion ${e.id} listed twice`);
    seen.add(e.id);
  }
  const ranked = [...eligible].sort((x, y) => y.points - x.points || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const selected: SelectionInput[] = [...locked];
  const suppressed: Suppressed[] = [];
  for (const c of ranked) {
    const blocker = selected.find((s) => !canStack(s.id, c.id) || !canStack(c.id, s.id));
    if (blocker) suppressed.push({ id: c.id, reason: 'NOT_STACKABLE_LOWER_BENEFIT', beatenBy: blocker.id });
    else selected.push(c);
  }
  return { selected: selected.filter((x) => !locked.some((l) => l.id === x.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)), suppressed };
}

/**
 * Explicit stacking: a pair stacks when either promotion names the other in `stacksWith`. A definition is immutable once active, so a newer promotion must be
 * able to opt in to an older active one; both are created by an authorised manager of the same business, and the service only compares one business's promotions.
 */
export function explicitStacking(stacksWith: ReadonlyMap<string, ReadonlySet<string>>): (a: string, b: string) => boolean {
  return (a, b) => a !== b && ((stacksWith.get(a)?.has(b) ?? false) || (stacksWith.get(b)?.has(a) ?? false));
}
