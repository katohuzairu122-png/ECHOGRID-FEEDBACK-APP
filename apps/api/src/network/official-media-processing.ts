import { sha256Hex } from '../assets/asset-store';
import { IMAGE_TYPES, maxBytesFor } from '../assets/image-validation';
import { prepareImageUpload } from '../assets/image-prepare';
import { MAX_VIDEO_PREFLIGHT_BYTES, preflightVideo } from '../assets/video-preflight';
import { AppError } from '../lib/errors';
import type { OfficialDraftScope, QuarantineReference } from './official-media-quarantine';

type Quarantined = QuarantineReference & { bytes: Uint8Array };
type ProcessingInput = { bytes: Uint8Array; checksum: string; contentType: string };
export type ProcessedMedia = {
  bytes: Uint8Array; inputSha256: string; outputSha256: string; contentType: string;
  decoded: true; metadataRemoved: true; durationMs: number | null;
};
export interface OfficialMediaProcessor {
  normalize(input: ProcessingInput): Promise<ProcessedMedia>;
}
export interface OfficialMediaModerator {
  screen(input: ProcessingInput): Promise<{ checksum: string; policyVersion: string; malware: 'PASS' | 'BLOCKED' | 'UNAVAILABLE'; content: 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED' | 'PENDING' | 'UNAVAILABLE' }>;
}
export type ScreenedOfficialMedia = {
  scope: OfficialDraftScope; inputSha256: string; outputSha256: string; contentType: string;
  bytes: Uint8Array; durationMs: number | null; policyVersion: string; readyForPublication: false;
};

const invalid = () => new AppError('Media processing evidence is invalid.', 422, 'MEDIA_PROCESSING_INVALID');
const unavailable = () => new AppError('Trusted media processing or screening is unavailable.', 503, 'MEDIA_PROCESSING_UNAVAILABLE');
const cap = (type: string) => type === 'video/mp4' ? MAX_VIDEO_PREFLIGHT_BYTES :
  (IMAGE_TYPES as readonly string[]).includes(type) ? maxBytesFor('post_image') : 0;

/**
 * MEDIA-04BD: server-only orchestration boundary. The processor and moderator must be
 * authenticated, isolated, Owner-authorized implementations supplied by server configuration,
 * never selected by a request. Mocks prove orchestration only, not real decoding or screening.
 * The returned evidence still requires durable storage and a locked revision-bound attachment
 * transaction. This function has no route and cannot approve or publish a post.
 */
export async function screenQuarantinedOfficialMedia(
  scope: OfficialDraftScope,
  source: Quarantined,
  processor?: OfficialMediaProcessor,
  moderator?: OfficialMediaModerator,
  beforeModeration?: () => Promise<void>,
): Promise<ScreenedOfficialMedia> {
  if (!processor || !moderator) throw unavailable();
  const bound = cap(source.contentType);
  const input = source.bytes.slice();
  if (!bound || !input.byteLength || input.byteLength > bound || source.byteSize !== input.byteLength ||
      source.readyForPublication !== false || await sha256Hex(input) !== source.checksum) throw invalid();

  let processed: ProcessedMedia;
  try { processed = await processor.normalize({ bytes: input.slice(), checksum: source.checksum, contentType: source.contentType }); }
  catch { throw unavailable(); }
  if (!processed || !(processed.bytes instanceof Uint8Array) ||
      processed.inputSha256 !== source.checksum || processed.contentType !== source.contentType ||
      processed.decoded !== true || processed.metadataRemoved !== true) throw invalid();
  const bytes = processed.bytes.slice();
  if (!bytes.byteLength || bytes.byteLength > bound || await sha256Hex(bytes) !== processed.outputSha256) throw invalid();

  if (processed.contentType === 'video/mp4') {
    const verdict = preflightVideo(bytes, processed.contentType);
    if (!verdict.ok || typeof processed.durationMs !== 'number' || !Number.isInteger(processed.durationMs) ||
        processed.durationMs <= 0 || processed.durationMs > 10000 || processed.durationMs !== verdict.durationMs) throw invalid();
  } else {
    const checked = prepareImageUpload(bytes, processed.contentType, 'post_image');
    if (!checked.ok || processed.durationMs !== null || await sha256Hex(checked.bytes) !== processed.outputSha256) throw invalid();
  }

  await beforeModeration?.();
  let screening: Awaited<ReturnType<OfficialMediaModerator['screen']>>;
  try { screening = await moderator.screen({ bytes: bytes.slice(), checksum: processed.outputSha256, contentType: processed.contentType }); }
  catch { throw unavailable(); }
  if (!screening || screening.checksum !== processed.outputSha256 || typeof screening.policyVersion !== 'string' ||
      !screening.policyVersion.trim() || screening.policyVersion.length > 128) throw invalid();
  if (screening.malware === 'UNAVAILABLE' || screening.content === 'UNAVAILABLE') throw unavailable();
  if (screening.malware === 'PASS' && screening.content === 'PENDING') {
    throw new AppError('Visual moderation is still processing.', 503, 'MEDIA_MODERATION_PENDING');
  }
  if (screening.malware !== 'PASS' || screening.content !== 'PASS') {
    throw new AppError('Media has not passed screening.', 422, 'MEDIA_SCREENING_NOT_PASSED');
  }
  return { scope: { ...scope }, inputSha256: source.checksum, outputSha256: processed.outputSha256,
    contentType: processed.contentType, bytes, durationMs: processed.durationMs,
    policyVersion: screening.policyVersion, readyForPublication: false };
}
