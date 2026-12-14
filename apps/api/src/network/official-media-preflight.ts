import { AppError } from '../lib/errors';
import { prepareImageUpload } from '../assets/image-prepare';
import { sha256Hex } from '../assets/asset-store';
import { maxBytesFor, IMAGE_TYPES } from '../assets/image-validation';
import { MAX_VIDEO_PREFLIGHT_BYTES, preflightVideo } from '../assets/video-preflight';

/** Read only up to the approved technical cap, even if Content-Length is forged or absent. */
async function boundedBody(request: Request, limit: number): Promise<Uint8Array> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit))
    throw new AppError('Media exceeds the preflight limit.', 413, 'MEDIA_TOO_LARGE');
  if (!request.body) throw new AppError('Choose a media file.', 422, 'MEDIA_INVALID');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw new AppError('Media exceeds the preflight limit.', 413, 'MEDIA_TOO_LARGE');
      }
      chunks.push(result.value);
    }
  } finally { reader.releaseLock(); }
  if (total === 0 || (declared !== null && Number(declared) !== total))
    throw new AppError('Invalid media length.', 422, 'MEDIA_INVALID');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/** Shared bounded preparation for preflight and private quarantine. Never grants attachment or publication authority. */
export async function prepareOfficialMedia(request: Request) {
  const contentType = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (contentType === 'video/mp4') {
    const bytes = await boundedBody(request, MAX_VIDEO_PREFLIGHT_BYTES);
    const verdict = preflightVideo(bytes, contentType);
    if (!verdict.ok) throw new AppError('Video preflight failed.', 422, 'MEDIA_INVALID', { problem: verdict.problem });
    return { bytes, verdict: { ...verdict, kind: 'video' as const, sha256: await sha256Hex(bytes), readyForPublication: false as const } };
  }
  if (!(IMAGE_TYPES as readonly string[]).includes(contentType))
    throw new AppError('Unsupported media type.', 415, 'MEDIA_INVALID');
  const bytes = await boundedBody(request, maxBytesFor('post_image'));
  const prepared = prepareImageUpload(bytes, contentType, 'post_image');
  if (!prepared.ok) throw new AppError('Image preflight failed.', 422, 'MEDIA_INVALID', { problem: prepared.problem });
  return { bytes: prepared.bytes, verdict: { kind: 'image' as const, ...prepared.verdict, sha256: await sha256Hex(prepared.bytes), readyForPublication: false as const } };
}

/** The HTTP preflight response never exposes or persists the prepared bytes. */
export async function preflightOfficialMedia(request: Request) {
  return (await prepareOfficialMedia(request)).verdict;
}
