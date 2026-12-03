/**
 * CCP-OD-07 (Owner ruling, 2026-12-03): analytics privacy thresholds by audience (PURE; no I/O, clock or database).
 *
 *   internal               minimum 5 distinct customers per published cell   (a business's own privacy-protected aggregates)
 *   cross_business_research minimum 10                                         (aggregates that combine more than one business, for research)
 *   public                 minimum 20                                         (aggregates published outside the platform)
 *
 * Every audience also gets the inference protection of `privacy-aggregate` (a cell dominated by one customer is suppressed; suppression is complementary, so a hidden
 * cell cannot be recovered by subtraction). The thresholds are fixed here, server-side: no caller can lower them (a caller may only ask for a HIGHER minimum), and an
 * unknown audience is refused. This module adds no route and grants no access: existing CRM and analytics authorization boundaries are unchanged, and there is still
 * no cross-business data-sharing path in the product.
 */
import { aggregate, AnalyticsPolicyError, type AggregateResult, type AnalyticsFact } from './privacy-aggregate';

export const PRIVACY_AUDIENCES = ['internal', 'cross_business_research', 'public'] as const;
export type PrivacyAudience = (typeof PRIVACY_AUDIENCES)[number];

export const MIN_CELL_SIZE_BY_AUDIENCE: Readonly<Record<PrivacyAudience, number>> = Object.freeze({ internal: 5, cross_business_research: 10, public: 20 });

/** OD-08: a cell is suppressed when one customer supplies this share (80%) of its money or more; only strictly lower shares publish. */
export const MAX_TOP_CONTRIBUTOR_SHARE_PERCENT = 80;

const isAudience = (a: unknown): a is PrivacyAudience => typeof a === 'string' && (PRIVACY_AUDIENCES as readonly string[]).includes(a);

export function minCellSizeFor(audience: PrivacyAudience): number {
  if (!isAudience(audience)) throw new AnalyticsPolicyError('unknown privacy audience');
  return MIN_CELL_SIZE_BY_AUDIENCE[audience];
}

/** Aggregates for an audience under that audience's threshold and the shared inference protection. `requestedMin` may only raise the threshold. */
export function aggregateForAudience(facts: readonly AnalyticsFact[], audience: PrivacyAudience, requestedMin?: number): AggregateResult {
  const floor = minCellSizeFor(audience);
  if (requestedMin !== undefined && (!Number.isInteger(requestedMin) || requestedMin < floor)) throw new AnalyticsPolicyError(`the minimum cell size for ${audience} is ${floor} and cannot be lowered`);
  return aggregate(facts, requestedMin ?? floor, { maxTopSharePercent: MAX_TOP_CONTRIBUTOR_SHARE_PERCENT });
}
