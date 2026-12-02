import { describe, expect, it } from 'vitest';
import { AssetStoreError, InMemoryAssetStore, objectPath, sha256Hex, type AssetStore } from './asset-store';
import { MAX_ASSET_BYTES } from './image-validation';

const A = { businessId: 'biz_aaaaaaaa', assetId: 'asset_0001' };
const B = { businessId: 'biz_bbbbbbbb', assetId: 'asset_0001' }; // same asset id, other business
const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);
const code = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof AssetStoreError ? e.code : 'other'; } };

/** The contract any AssetStore (in-memory today, an object store later) must pass. */
export function assetStoreContract(make: () => AssetStore) {
  describe('AssetStore contract', () => {
    it('round-trips bytes with a recorded checksum and returns copies', async () => {
      const s = make();
      const meta = await s.put(A, bytes(10), 'image/png');
      expect(meta).toEqual({ checksum: await sha256Hex(bytes(10)), size: 10, contentType: 'image/png' });
      const got = await s.get(A);
      expect(got?.bytes).toEqual(bytes(10));
      got!.bytes[0] = 99;
      expect((await s.get(A))!.bytes[0]).toBe(7);
    });
    it('isolates tenants: the same asset id in another business is a different object', async () => {
      const s = make();
      await s.put(A, bytes(4, 1), 'image/png');
      expect(await s.get(B)).toBeNull();
      expect(await s.exists(B)).toBe(false);
      expect(await s.delete(B)).toBe(false);
      await s.put(B, bytes(4, 2), 'image/png');
      expect((await s.get(A))!.bytes[0]).toBe(1);
      expect((await s.get(B))!.bytes[0]).toBe(2);
    });
    it('deletes only the addressed object', async () => {
      const s = make();
      await s.put(A, bytes(4), 'image/png');
      expect(await s.delete(A)).toBe(true);
      expect(await s.exists(A)).toBe(false);
      expect(await s.delete(A)).toBe(false);
    });
    it('refuses empty, oversized and badly typed objects', async () => {
      const s = make();
      expect(await code(s.put(A, bytes(0), 'image/png'))).toBe('EMPTY');
      expect(await code(s.put(A, bytes(MAX_ASSET_BYTES + 1), 'image/png'))).toBe('TOO_LARGE');
      expect(await code(s.put(A, bytes(1), 'image png'))).toBe('INVALID_KEY');
      expect(await code(s.put(A, bytes(MAX_ASSET_BYTES), 'image/png'))).toBe('ok');
    });
    it('refuses keys that could traverse paths or collide across tenants', async () => {
      const s = make();
      for (const bad of ['../etc/passwd', 'a/b', 'short', 'has space!', '', 'x'.repeat(65)]) {
        expect(await code(s.put({ businessId: bad, assetId: 'asset_0001' }, bytes(1), 'image/png'))).toBe('INVALID_KEY');
        expect(await code(s.get({ businessId: 'biz_aaaaaaaa', assetId: bad }))).toBe('INVALID_KEY');
      }
    });
  });
}

describe('InMemoryAssetStore', () => {
  assetStoreContract(() => new InMemoryAssetStore());
  it('derives a business-scoped object path', () => {
    expect(objectPath(A)).toBe('businesses/biz_aaaaaaaa/assets/asset_0001');
    expect(objectPath(A)).not.toBe(objectPath(B));
  });
  it('throws on integrity failure instead of returning altered bytes', async () => {
    const s = new InMemoryAssetStore();
    await s.put(A, bytes(8), 'image/png');
    s.corruptForTest(A);
    expect(await code(s.get(A))).toBe('INTEGRITY');
  });
});
