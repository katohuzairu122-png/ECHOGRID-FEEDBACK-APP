import { AppError } from '../lib/errors';
import { prepareImageUpload } from './image-prepare';
import { AssetStoreError, sha256Hex, type AssetStore } from './asset-store';
import { maxBytesFor } from './image-validation';
import type { BusinessAssetRow, BusinessAssetService } from './business-asset.service';

/**
 * Shared upload pipeline for a business image of a fixed kind: declared length cap, byte-level validation, metadata stripping, checksum, de-duplication,
 * registry row, stored bytes. A failed store never leaves a pending row behind. Used by the Community post image routes (kind `post_image`).
 */
export async function ingestBusinessImage(
  service: BusinessAssetService, store: AssetStore,
  input: { businessId: string; actorUserId: string; kind: string; declaredType: string; declaredLength: number; read: () => Promise<Uint8Array> },
): Promise<{ row: BusinessAssetRow; created: boolean }> {
  if (!Number.isFinite(input.declaredLength) || input.declaredLength < 1) throw new AppError('A Content-Length is required.', 422, 'LENGTH_REQUIRED');
  if (input.declaredLength > maxBytesFor(input.kind)) throw new AppError('This image is too large.', 422, 'ASSET_TOO_LARGE');
  const prepared = prepareImageUpload(await input.read(), input.declaredType, input.kind);
  if (!prepared.ok) throw new AppError('This image cannot be accepted.', 422, 'ASSET_INVALID', { problem: prepared.problem });
  const sha256 = await sha256Hex(prepared.bytes);
  const existing = await service.findLive(input.businessId, input.kind, sha256);
  if (existing?.status === 'ready') return { row: existing, created: false };
  const row = await service.registerPending(input.businessId, input.actorUserId, { kind: input.kind, sha256, verdict: prepared.verdict });
  try {
    await store.put({ businessId: row.businessId, assetId: row.id }, prepared.bytes, prepared.verdict.contentType);
  } catch (e) {
    await service.remove(row.businessId, row.id).catch(() => undefined);
    if (e instanceof AssetStoreError) throw new AppError('Image storage failed.', e.code === 'INTEGRITY' ? 500 : 503, 'STORAGE_FAILED');
    throw e;
  }
  return { row: await service.markReady(row.businessId, row.id), created: true };
}

/** Reads a stored image, refusing bytes that do not match the registry checksum. Returns null when the asset is not ready or has no bytes. */
export async function readStoredImage(store: AssetStore, row: Pick<BusinessAssetRow, 'businessId' | 'id' | 'sha256' | 'status'>) {
  if (row.status !== 'ready') return null;
  let object;
  try { object = await store.get({ businessId: row.businessId, assetId: row.id }); } catch (e) {
    if (e instanceof AssetStoreError) throw new AppError('Image storage failed.', 503, 'STORAGE_FAILED');
    throw e;
  }
  if (!object) return null;
  if (object.checksum !== row.sha256) throw new AppError('Image storage failed.', 500, 'STORAGE_FAILED');
  return object.bytes;
}

export const IMAGE_RESPONSE_HEADERS = (contentType: string) => ({
  'Content-Type': contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline',
});
