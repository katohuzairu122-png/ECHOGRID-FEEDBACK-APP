import { describe, expect, it } from 'vitest';
import { ownedAssetIdsForDesign } from './business-asset.service';

const rows = [{ id: 'logo-asset-1', kind: 'card_logo' }, { id: 'stamp-asset-1', kind: 'card_stamp' }, { id: 'bg-asset-001', kind: 'card_background' }];

describe('ownedAssetIdsForDesign', () => {
  it('includes only ready assets whose kind matches the slot', () => {
    const owned = ownedAssetIdsForDesign({ logoAssetId: 'logo-asset-1', earnedStampAssetId: 'stamp-asset-1', unearnedStampAssetId: 'stamp-asset-1', backgroundAssetId: 'bg-asset-001' }, rows);
    expect([...owned].sort()).toEqual(['bg-asset-001', 'logo-asset-1', 'stamp-asset-1']);
  });
  it('leaves out an asset used in a slot of the wrong kind, and unknown ids', () => {
    expect(ownedAssetIdsForDesign({ logoAssetId: 'stamp-asset-1' }, rows).size).toBe(0);
    expect(ownedAssetIdsForDesign({ logoAssetId: 'someone-elses-1' }, rows).size).toBe(0);
  });
  it('excludes an id that is right in one slot but wrong in another', () => {
    expect(ownedAssetIdsForDesign({ earnedStampAssetId: 'stamp-asset-1', backgroundAssetId: 'stamp-asset-1' }, rows).size).toBe(0);
  });
  it('ignores non-string and absent slots', () => {
    expect(ownedAssetIdsForDesign({ logoAssetId: 42, backgroundAssetId: undefined }, rows).size).toBe(0);
  });
});
