import { describe, expect, it } from 'vitest';
import { AssetStoreError } from './asset-store';
import { assetStoreContract } from './asset-store.test';
import { FakeR2Bucket, R2AssetStore } from './r2-asset-store';

const A = { businessId: 'biz_aaaaaaaa', assetId: 'asset_0001' };
const code = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof AssetStoreError ? e.code : 'other'; } };

describe('R2AssetStore', () => {
  assetStoreContract(() => new R2AssetStore(new FakeR2Bucket()));

  it('writes to the tenant-scoped path with checksum and tenant stamp', async () => {
    const bucket = new FakeR2Bucket();
    await new R2AssetStore(bucket).put(A, new Uint8Array([1, 2, 3]), 'image/png');
    const obj = bucket.objects.get('businesses/biz_aaaaaaaa/assets/asset_0001')!;
    expect(obj.contentType).toBe('image/png');
    expect(obj.custom?.businessId).toBe('biz_aaaaaaaa');
    expect(obj.custom?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('refuses altered bytes, a missing checksum and a foreign tenant stamp', async () => {
    const bucket = new FakeR2Bucket();
    const store = new R2AssetStore(bucket);
    await store.put(A, new Uint8Array([1, 2, 3]), 'image/png');
    const obj = bucket.objects.get('businesses/biz_aaaaaaaa/assets/asset_0001')!;
    obj.bytes[0] = 9;
    expect(await code(store.get(A))).toBe('INTEGRITY');
    obj.bytes[0] = 1;
    expect(await code(store.get(A))).toBe('ok');
    delete obj.custom!.sha256;
    expect(await code(store.get(A))).toBe('INTEGRITY');
    await store.put(A, new Uint8Array([1, 2, 3]), 'image/png');
    bucket.objects.get('businesses/biz_aaaaaaaa/assets/asset_0001')!.custom!.businessId = 'biz_bbbbbbbb';
    expect(await code(store.get(A))).toBe('INTEGRITY');
  });
  it('turns a provider failure into PROVIDER on every operation, never a partial success', async () => {
    const bucket = new FakeR2Bucket();
    const store = new R2AssetStore(bucket);
    bucket.failNext = true;
    expect(await code(store.put(A, new Uint8Array([1]), 'image/png'))).toBe('PROVIDER');
    expect(bucket.objects.size).toBe(0);
    await store.put(A, new Uint8Array([1]), 'image/png');
    for (const op of [() => store.get(A), () => store.exists(A), () => store.delete(A)]) { bucket.failNext = true; expect(await code(op())).toBe('PROVIDER'); }
    expect(bucket.objects.size).toBe(1);
  });
});
