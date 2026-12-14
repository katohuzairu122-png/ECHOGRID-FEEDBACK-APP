/**
 * CONT-20 (CCP-D12): the Cloudflare R2 implementation of the AssetStore contract. It is written against the small structural `R2BucketLike` (a real R2 bucket
 * binding satisfies it), so it is tested with an in-memory fake and NO live bucket is provisioned or bound by this change. Objects live at the tenant-scoped path
 * derived by `objectPath`; the SHA-256 is stored with the object and re-checked on every read; a provider failure becomes `AssetStoreError('PROVIDER')` and never
 * a partial success.
 */
import { AssetStoreError, checkPut, objectPath, sha256Hex, type AssetKey, type AssetStore, type StoredMeta, type StoredObject } from './asset-store';

export interface R2ObjectBodyLike {
  /** Cloudflare R2 provides size; older structural adapters may omit it. */
  size?: number | undefined;
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string | undefined } | undefined;
  customMetadata?: Record<string, string> | undefined;
}
export interface R2BucketLike {
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<unknown>;
  delete(key: string): Promise<void>;
}

const provider = async <T>(op: () => Promise<T>): Promise<T> => {
  try { return await op(); } catch (e) {
    if (e instanceof AssetStoreError) throw e;
    throw new AssetStoreError('PROVIDER');
  }
};

export class R2AssetStore implements AssetStore {
  /** `maxBytes` defaults to the public-image ceiling; the private evidence store passes its own (10 MB). */
  constructor(private readonly bucket: R2BucketLike, private readonly maxBytes?: number) {}

  async put(key: AssetKey, bytes: Uint8Array, contentType: string): Promise<StoredMeta> {
    const path = checkPut(key, bytes, contentType, this.maxBytes);
    const checksum = await sha256Hex(bytes);
    await provider(() => this.bucket.put(path, bytes, { httpMetadata: { contentType }, customMetadata: { sha256: checksum, businessId: key.businessId } }));
    return { checksum, size: bytes.byteLength, contentType };
  }

  async get(key: AssetKey): Promise<StoredObject | null> {
    const path = objectPath(key);
    const found = await provider(() => this.bucket.get(path));
    if (!found) return null;
    const bytes = new Uint8Array(await provider(() => found.arrayBuffer()));
    const recorded = found.customMetadata?.sha256;
    // An object written outside this adapter (no recorded checksum), a different tenant stamp, or altered bytes is never returned.
    if (!recorded || found.customMetadata?.businessId !== key.businessId || (await sha256Hex(bytes)) !== recorded) throw new AssetStoreError('INTEGRITY');
    return { bytes, checksum: recorded, size: bytes.byteLength, contentType: found.httpMetadata?.contentType ?? 'application/octet-stream' };
  }

  async exists(key: AssetKey): Promise<boolean> {
    const path = objectPath(key);
    return (await provider(() => this.bucket.head(path))) !== null;
  }

  async delete(key: AssetKey): Promise<boolean> {
    const path = objectPath(key);
    const existed = (await provider(() => this.bucket.head(path))) !== null;
    if (existed) await provider(() => this.bucket.delete(path));
    return existed;
  }
}

/** In-memory R2 stand-in for tests: same shape as the binding, no network. */
export class FakeR2Bucket implements R2BucketLike {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType?: string; custom?: Record<string, string> }>();
  failNext = false;
  private maybeFail() { if (this.failNext) { this.failNext = false; throw new Error('r2 unavailable'); } }
  async put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType: string }; customMetadata?: Record<string, string> }) {
    this.maybeFail();
    this.objects.set(key, { bytes: new Uint8Array(value instanceof Uint8Array ? value : new Uint8Array(value)).slice(), ...(options?.httpMetadata ? { contentType: options.httpMetadata.contentType } : {}), ...(options?.customMetadata ? { custom: options.customMetadata } : {}) });
  }
  async get(key: string): Promise<R2ObjectBodyLike | null> {
    this.maybeFail();
    const o = this.objects.get(key);
    if (!o) return null;
    return { size: o.bytes.byteLength, arrayBuffer: async () => o.bytes.slice().buffer as ArrayBuffer, httpMetadata: { contentType: o.contentType }, customMetadata: o.custom };
  }
  async head(key: string) { this.maybeFail(); return this.objects.has(key) ? {} : null; }
  async delete(key: string) { this.maybeFail(); this.objects.delete(key); }
}
