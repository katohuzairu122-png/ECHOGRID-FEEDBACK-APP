import { sha256Hex } from '../assets/asset-store';
import { preflightStudioVideo, MAX_VIDEO_PREFLIGHT_BYTES } from '../assets/video-preflight';
import { AppError } from '../lib/errors';
import type { OfficialMediaProcessor } from './official-media-processing';

const invalid = () => new AppError('Studio audiovisual processing evidence is invalid.', 422, 'STUDIO_AV_INVALID');

/** Internal candidate normalization only. Callers must resolve draft and publisher authority
 * before invocation. This boundary neither persists nor grants publication eligibility. */
export async function normalizeStudioCandidate(source: Uint8Array, expectedSha256: string, processor?: OfficialMediaProcessor) {
  if (!processor) throw new AppError('Trusted processor unavailable.', 503, 'MEDIA_PROCESSING_UNAVAILABLE');
  if (!source.byteLength || source.byteLength > MAX_VIDEO_PREFLIGHT_BYTES || !/^[a-f0-9]{64}$/.test(expectedSha256)) throw invalid();
  const input = source.slice();
  if (await sha256Hex(input) !== expectedSha256 || !preflightStudioVideo(input, 'video/mp4').ok) throw invalid();
  let output: Awaited<ReturnType<OfficialMediaProcessor['normalize']>>;
  try { output = await processor.normalize({bytes:input.slice(),checksum:expectedSha256,contentType:'video/mp4'}); }
  catch { throw new AppError('Trusted processor unavailable.',503,'MEDIA_PROCESSING_UNAVAILABLE'); }
  if (!output || !(output.bytes instanceof Uint8Array) || output.inputSha256 !== expectedSha256 ||
      output.contentType !== 'video/mp4' || output.decoded !== true || output.metadataRemoved !== true ||
      !output.bytes.byteLength || output.bytes.byteLength > MAX_VIDEO_PREFLIGHT_BYTES) throw invalid();
  const bytes = output.bytes.slice();
  const verdict = preflightStudioVideo(bytes,'video/mp4');
  if (!verdict.ok || verdict.durationMs !== output.durationMs || await sha256Hex(bytes) !== output.outputSha256) throw invalid();
  return {bytes,inputSha256:expectedSha256,outputSha256:output.outputSha256,durationMs:verdict.durationMs,
    contentType:'video/mp4' as const,readyForPublication:false as const};
}
