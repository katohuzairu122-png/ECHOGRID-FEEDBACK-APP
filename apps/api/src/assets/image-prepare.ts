import { validateImageUpload, type ImageVerdict } from './image-validation';
import { stripImageMetadata } from './image-sanitize';

/**
 * OD-34: the one preparation step for an uploaded image: validate the bytes, strip unnecessary metadata, then validate the CLEANED bytes again so the stored
 * object, its recorded size, dimensions and SHA-256 all describe exactly what is kept. Returns the bytes to store with their verdict, or the refusal.
 */
export function prepareImageUpload(bytes: Uint8Array, declaredType: string, kind: string): { ok: true; bytes: Uint8Array; verdict: Extract<ImageVerdict, { ok: true }> } | { ok: false; problem: Extract<ImageVerdict, { ok: false }>['problem'] } {
  const first = validateImageUpload(bytes, declaredType, kind);
  if (!first.ok) return { ok: false, problem: first.problem };
  const cleaned = stripImageMetadata(bytes, first.contentType);
  if (cleaned === null) return { ok: false, problem: 'corrupt' };
  const second = validateImageUpload(cleaned, first.contentType, kind);
  if (!second.ok) return { ok: false, problem: second.problem };
  return { ok: true, bytes: cleaned, verdict: second };
}
