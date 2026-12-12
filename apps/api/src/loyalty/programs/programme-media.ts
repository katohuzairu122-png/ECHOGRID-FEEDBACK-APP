/**
 * OD-37: the image slots of a published card design that a CUSTOMER's card may show, and the design key each one reads. The customer never names an asset:
 * they ask for a slot, and the server resolves it from the business's own published design (tenant-scoped, ready assets only).
 */
export const MEDIA_SLOTS = ['logo', 'background', 'product', 'earned_stamp', 'unearned_stamp'] as const;
export type MediaSlot = (typeof MEDIA_SLOTS)[number];
const DESIGN_KEY: Record<MediaSlot, string> = { logo: 'logoAssetId', background: 'backgroundAssetId', product: 'productAssetId', earned_stamp: 'earnedStampAssetId', unearned_stamp: 'unearnedStampAssetId' };

export const CASHIER_CARD_MEDIA_KINDS = { logo: 'card_logo', background: 'card_background', product: 'reward_image' } as const;
export type CashierCardMediaSlot = keyof typeof CASHIER_CARD_MEDIA_KINDS;
export function isCashierCardMediaSlot(slot: string): slot is CashierCardMediaSlot {
  return Object.hasOwn(CASHIER_CARD_MEDIA_KINDS, slot);
}

export const isMediaSlot = (v: string): v is MediaSlot => (MEDIA_SLOTS as readonly string[]).includes(v);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The asset id stored for a slot in a design's JSON, or null when absent or not a UUID. */
export function mediaAssetIdFor(design: Record<string, unknown>, slot: MediaSlot): string | null {
  const v = design[DESIGN_KEY[slot]];
  return typeof v === 'string' && UUID.test(v) ? v : null;
}
