import { MAX_ASSET_BYTES } from './image-validation';

/**
 * CONT-10: provider-independent storage for asset BYTES. The registry (`business_assets`, migration 0124) holds metadata only; where the bytes live
 * is a separate decision (an object store is a paid, Owner-authorised binding and is NOT bound here). This module defines the contract any such
 * store must satisfy and ships an in-memory implementation used for tests and local development.
 *
 * Guarantees every implementation must keep (the contract tests in asset-store.test.ts run against any store passed to them):
 *  - tenant isolation: an object is addressed by BOTH business id and asset id; another business can never read, overwrite, probe or delete it;
 *  - integrity: the SHA-256 of the bytes is recorded on write and re-checked on read; a mismatch throws instead of returning altered bytes;
 *  - bounded: empty and oversized objects are refused; keys are restricted to a safe alphabet so no provider can be steered by a crafted id.
 */
export interface AssetKey { businessId: string; assetId: string }
export interface StoredMeta { checksum: string; size: number; contentType: string }
export interface StoredObject extends StoredMeta { bytes: Uint8Array }

export class AssetStoreError extends Error {
  constructor(public readonly code: 'INVALID_KEY' | 'EMPTY' | 'TOO_LARGE' | 'INTEGRITY' | 'PROVIDER') { super(code); }
}

export interface AssetStore {
  put(key: AssetKey, bytes: Uint8Array, contentType: string): Promise<StoredMeta>;
  get(key: AssetKey): Promise<StoredObject | null>;
  exists(key: AssetKey): Promise<boolean>;
  delete(key: AssetKey): Promise<boolean>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CONTENT_TYPE = /^[a-z]+\/[a-z0-9.+-]+$/;

/** The one object path every provider derives from a key, so path traversal and cross-tenant collisions are impossible by construction. */
export function objectPath(key: AssetKey): string {
  if (!SAFE_ID.test(key.businessId) || !SAFE_ID.test(key.assetId)) throw new AssetStoreError('INVALID_KEY');
  return `businesses/${key.businessId}/assets/${key.assetId}`;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function checkPut(key: AssetKey, bytes: Uint8Array, contentType: string, maxBytes: number = MAX_ASSET_BYTES): string {
  const path = objectPath(key);
  if (bytes.byteLength === 0) throw new AssetStoreError('EMPTY');
  if (bytes.byteLength > maxBytes) throw new AssetStoreError('TOO_LARGE');
  if (!CONTENT_TYPE.test(contentType)) throw new AssetStoreError('INVALID_KEY');
  return path;
}

/** In-memory store: synthetic, per-instance, never persisted, never networked. */
export class InMemoryAssetStore implements AssetStore {
  private readonly objects = new Map<string, StoredObject>();

  async put(key: AssetKey, bytes: Uint8Array, contentType: string): Promise<StoredMeta> {
    const path = checkPut(key, bytes, contentType);
    const copy = bytes.slice();
    const meta: StoredMeta = { checksum: await sha256Hex(copy), size: copy.byteLength, contentType };
    this.objects.set(path, { ...meta, bytes: copy });
    return meta;
  }
  async get(key: AssetKey): Promise<StoredObject | null> {
    const found = this.objects.get(objectPath(key));
    if (!found) return null;
    if ((await sha256Hex(found.bytes)) !== found.checksum) throw new AssetStoreError('INTEGRITY');
    return { ...found, bytes: found.bytes.slice() };
  }
  async exists(key: AssetKey): Promise<boolean> { return this.objects.has(objectPath(key)); }
  async delete(key: AssetKey): Promise<boolean> { return this.objects.delete(objectPath(key)); }
  /** Test hook only: simulates storage corruption. */
  corruptForTest(key: AssetKey): void {
    const found = this.objects.get(objectPath(key));
    if (found) found.bytes[0] = (found.bytes[0]! + 1) & 0xff;
  }
}
