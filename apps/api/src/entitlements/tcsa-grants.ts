import type { CommercialGrant } from './tcsa-commercial';

/**
 * TCSA-01: the OWNER-APPROVED commercial grants. Deliberately EMPTY.
 *
 * No price, allowance, trial or usage limit has been approved for the survey, campaign, referral-ticket, product-promotion or usage-expansion
 * capabilities, and this code must not invent one ("Do not invent pricing, usage allowances or commercial terms"). With no grant every commercial
 * capability is refused (`unapproved_grant`), so nothing can be published, claimed or metered in practice. The Owner approves a plan by adding one
 * entry here (planId from `billing/subscription-catalog.ts`, capabilities and explicit numeric limits) and releasing the change; the tests pin this list.
 * Growth is the PROPOSED primary package for full survey and campaign capability; that proposal is not an approval.
 */
export const APPROVED_COMMERCIAL_GRANTS: readonly CommercialGrant[] = Object.freeze([]);
