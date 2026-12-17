/**
 * PCA-05: pure, internal candidate filtering for review and testing.
 * Never use client assertions as verified facts. This module is deliberately
 * NOT mounted as a customer recommendation API. A future adapter must obtain
 * every fact from live authoritative records and prove customer consent.
 * No scoring weights, location inference, or automatic allocation.
 */
export type MatchingCandidate = {
  businessId: string;
  offerId: string;
  active: boolean;
  verified: boolean;
  capabilityApproved: boolean;
  offerApproved: boolean;
  startsAt: number;
  endsAt: number;
  capacityRemaining: number;
  customerEligible: boolean;
  existingRelationship: boolean;
  categoryId: string | null;
  areaCode: string | null;
};
export type MatchContext = {
  originBusinessId: string;
  exitConfirmed: boolean;
  exitReversed: boolean;
  affectedCustomer: boolean;
  customerActive: boolean;
  customerOptedOut: boolean;
  // Explicitly chosen filter inputs only; no precise location or profile inference.
  categoryId?: string;
  areaCode?: string;
  now: number;
};
export function previewContinuityMatches(context: MatchContext, candidates: readonly MatchingCandidate[]) {
  if (!Number.isFinite(context.now) || !context.exitConfirmed || context.exitReversed ||
      !context.affectedCustomer || !context.customerActive || context.customerOptedOut) return [];
  const eligible = candidates.filter(c =>
    c.businessId !== context.originBusinessId && c.active && c.verified &&
    c.capabilityApproved && c.offerApproved && c.customerEligible && !c.existingRelationship &&
    Number.isFinite(c.startsAt) && Number.isFinite(c.endsAt) &&
    c.startsAt <= context.now && context.now < c.endsAt &&
    Number.isSafeInteger(c.capacityRemaining) && c.capacityRemaining > 0 &&
    (context.categoryId === undefined || c.categoryId === context.categoryId) &&
    (context.areaCode === undefined || c.areaCode === context.areaCode));
  // Stable neutral ordering, not a claim of relevance or a weighted algorithm.
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  const result = new Map<string, { businessId: string; offerId: string }>();
  for (const c of eligible) result.set(c.businessId + ':' + c.offerId, { businessId: c.businessId, offerId: c.offerId });
  return [...result.values()].sort((a,b) => compare(a.businessId,b.businessId) || compare(a.offerId,b.offerId));
}
