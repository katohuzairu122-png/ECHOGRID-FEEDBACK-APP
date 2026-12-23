/** TCSA screens: shapes of the staff GET /tcsa/publications and customer GET /customer-tcsa/{publications,tickets} responses. Read failures are never shown as empty lists. */
export type TcsaLoad<T> = { status: 'ready'; data: T } | { status: 'forbidden' | 'unavailable' | 'off' };

export interface TcsaPublicationRow { id: string; audience: string; template: string | null; status: 'pending_review' | 'active' | 'closed'; createdAt: string; tickets: number; redeemed: number }
export interface TcsaProduct { name: string; description?: string; imageUrl?: string; regularUnitMinor: number; promoUnitMinor: number; maxPerCustomer: number }
export interface TcsaOffer { product?: TcsaProduct; id: string; businessId: string; template: string; rewardMinor: number; currency: string; starts: number; ends: number; rules: { kind: 'referral' | 'survey' | 'purchase' | 'community'; count: number }[] }
export interface TcsaTicket { id: string; publicationId: string; businessId: string; state: 'claimed' | 'active' | 'redeemed' | 'expired' | 'revoked'; claimedAt: string }

/** Templates the form offers: those whose rules can be evidenced today (referral, survey, purchase). Product-bound, community and free-form ones are not offered. */
export const PUBLISHABLE_TEMPLATES = ['referral', 'survey', 'purchase_feedback', 'market_research', 'repeat_purchase', 'minimum_spend', 'product_promotion'] as const;
export type PublishableTemplate = (typeof PUBLISHABLE_TEMPLATES)[number];
export const TEMPLATE_RULES: Record<PublishableTemplate, readonly ('referral' | 'survey' | 'purchase')[]> = {
  referral: ['referral'], survey: ['survey'], purchase_feedback: ['purchase', 'survey'], market_research: ['survey'], repeat_purchase: ['purchase'], minimum_spend: ['purchase'], product_promotion: ['purchase'],
};
