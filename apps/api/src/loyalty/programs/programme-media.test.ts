import { describe, expect, it } from 'vitest';
import { isMediaSlot, mediaAssetIdFor, MEDIA_SLOTS } from './programme-media';

const ID = '6f0f1c5e-0000-4000-8000-0000000000a1';
describe('OD-37 programme media slots', () => {
  it('knows exactly the customer-visible slots', () => {
    expect([...MEDIA_SLOTS]).toEqual(['logo', 'background', 'product', 'earned_stamp', 'unearned_stamp']);
    expect(isMediaSlot('earned_stamp')).toBe(true);
    expect(isMediaSlot('unearned_stamp')).toBe(true);
    expect(isMediaSlot('logo')).toBe(true);
    for (const bad of ['stamp', 'evidence', '../x', '', 'LOGO']) expect(isMediaSlot(bad)).toBe(false);
  });
  it('reads a slot only from a well-formed asset id', () => {
    const d = { logoAssetId: ID, backgroundAssetId: 'not-a-uuid', productAssetId: 5 };
    expect(mediaAssetIdFor(d, 'logo')).toBe(ID);
    expect(mediaAssetIdFor(d, 'background')).toBeNull();
    expect(mediaAssetIdFor(d, 'product')).toBeNull();
    expect(mediaAssetIdFor({}, 'logo')).toBeNull();
    expect(mediaAssetIdFor({ earnedStampAssetId: ID, unearnedStampAssetId: 'nope' }, 'earned_stamp')).toBe(ID);
    expect(mediaAssetIdFor({ earnedStampAssetId: ID, unearnedStampAssetId: 'nope' }, 'unearned_stamp')).toBeNull();
  });
});
