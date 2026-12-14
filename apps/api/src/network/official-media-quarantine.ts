import { sha256Hex, AssetStoreError } from '../assets/asset-store';
import type { R2BucketLike } from '../assets/r2-asset-store';
import { maxBytesFor, IMAGE_TYPES } from '../assets/image-validation';
import { MAX_VIDEO_PREFLIGHT_BYTES } from '../assets/video-preflight';
import { prepareOfficialMedia } from './official-media-preflight';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const DIGEST = /^[a-f0-9]{64}$/;

/** These values must come from a locked, own official draft, never a client-supplied identity.
 * Quarantine is not an attachment registry; callers must separately enforce revision authority,
 * durable quota/retention, and moderation before exposing a staging route.
 */
export interface OfficialDraftScope {
  authorUserId: string;
  revisionId: string;
  contentDigest: string;
}
export interface QuarantineReference {
  checksum: string;
  contentType: string;
  byteSize: number;
  readyForPublication: false;
}

function key(scope: OfficialDraftScope, checksum: string): string {
  if (!UUID.test(scope.authorUserId) || !UUID.test(scope.revisionId) ||
      !DIGEST.test(scope.contentDigest) || !DIGEST.test(checksum)) throw new AssetStoreError('INVALID_KEY');
  return `official/quarantine/${scope.authorUserId}/${scope.revisionId}/${scope.contentDigest}/${checksum}`;
}

function cap(type: string): number {
  if (type === 'video/mp4') return MAX_VIDEO_PREFLIGHT_BYTES;
  return (IMAGE_TYPES as readonly string[]).includes(type) ? maxBytesFor('post_image') : 0;
}
const provider = async <T>(op: () => Promise<T>): Promise<T> => {
  try { return await op(); } catch (error) {
    if (error instanceof AssetStoreError) throw error;
    throw new AssetStoreError('PROVIDER');
  }
};

/** Private, content-addressed official-media quarantine. A dedicated private bucket must
 * be supplied by the caller; never reuse business/customer/evidence buckets or expose
 * public URLs. Only exact sanitized/checked bytes are stored. Video here is still UNDECODED.
 * No method can approve, attach, moderate or publish a file.
 */
export class OfficialMediaQuarantine {
  constructor(private readonly bucket: R2BucketLike) {}

  async stage(scope: OfficialDraftScope, request: Request): Promise<QuarantineReference> {
    // Refuse malformed scope before reading untrusted bytes.
    key(scope, '0'.repeat(64));
    const { bytes, verdict } = await prepareOfficialMedia(request);
    const checksum = verdict.sha256;
    const contentType = verdict.contentType;
    const byteSize = bytes.byteLength;
    const path = key(scope, checksum);
    const existing = await this.read(scope, checksum);
    if (existing) {
      if (existing.contentType !== contentType || existing.byteSize !== byteSize) throw new AssetStoreError('INTEGRITY');
      return { checksum, contentType, byteSize, readyForPublication: false };
    }
    await provider(() => this.bucket.put(path, bytes, {
      httpMetadata: { contentType },
      customMetadata: { sha256: checksum, authorUserId: scope.authorUserId, revisionId: scope.revisionId,
        contentDigest: scope.contentDigest, byteSize: String(byteSize), state: 'quarantine' },
    }));
    return { checksum, contentType, byteSize, readyForPublication: false };
  }

  async read(scope: OfficialDraftScope, checksum: string): Promise<(QuarantineReference & { bytes: Uint8Array }) | null> {
    const object = await provider(() => this.bucket.get(key(scope, checksum)));
    if (!object) return null;
    const metadata = object.customMetadata;
    const contentType = object.httpMetadata?.contentType ?? '';
    const limit = cap(contentType);
    const byteSize = Number(metadata?.byteSize);
    if (metadata?.state !== 'quarantine' || metadata.sha256 !== checksum ||
        metadata.authorUserId !== scope.authorUserId || metadata.revisionId !== scope.revisionId ||
        metadata.contentDigest !== scope.contentDigest || !limit ||
        !Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > limit) throw new AssetStoreError('INTEGRITY');
    const bytes = new Uint8Array(await provider(() => object.arrayBuffer()));
    if (bytes.byteLength !== byteSize || await sha256Hex(bytes) !== checksum) throw new AssetStoreError('INTEGRITY');
    return { bytes, checksum, contentType, byteSize, readyForPublication: false };
  }
}
