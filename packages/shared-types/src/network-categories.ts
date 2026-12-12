/**
 * MEDIA-02F: closed set of BUSINESS publication categories. The identifier is the only stored value (stable, never translated); the label and icon are
 * presentation. A category is a LABEL only: it never creates a reward, an offer record, an event booking or a job application. Special Offer and
 * Loyalty Reward posts are informational text unless the business separately configures an authoritative reward record.
 */
export const BUSINESS_POST_CATEGORIES = [
  'announcement', 'business_update', 'product', 'service', 'special_offer', 'loyalty_reward',
  'event', 'customer_appreciation', 'branch_announcement', 'education', 'recruitment',
] as const;
export type BusinessPostCategory = (typeof BUSINESS_POST_CATEGORIES)[number];
export function isBusinessPostCategory(value: unknown): value is BusinessPostCategory {
  return typeof value === 'string' && (BUSINESS_POST_CATEGORIES as readonly string[]).includes(value);
}
