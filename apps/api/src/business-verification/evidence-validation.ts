import { stripImageMetadata } from '../assets/image-sanitize';
import { validateImageUpload } from '../assets/image-validation';

/** OD-34: confidential verification documents (PDF, PNG, JPEG, WebP), at most 10 MB. NOT public media: these never touch the public asset registry or bucket. */
export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
export const EVIDENCE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;

/** PDF features that run code, launch programs, embed files or hide behaviour. A verification scan needs none of them. */
const ACTIVE_PDF_TOKENS = ['/JavaScript', '/JS', '/Launch', '/EmbeddedFile', '/OpenAction', '/AA', '/RichMedia', '/SubmitForm', '/GoToR', '/GoToE', '/XFA', '/Encrypt'];
const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

export type EvidenceProblem = 'empty' | 'too_large' | 'type_unsupported' | 'type_mismatch' | 'corrupt' | 'active_content';
export type EvidenceVerdict = { ok: true; bytes: Uint8Array; contentType: (typeof EVIDENCE_TYPES)[number] } | { ok: false; problem: EvidenceProblem };

const sniff = (b: Uint8Array): (typeof EVIDENCE_TYPES)[number] | null => {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf';
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && latin1(b.subarray(0, 4)) === 'RIFF' && latin1(b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
};

/** Validates from the BYTES (the declared type is only compared), refuses active PDF content, and strips metadata from images. PDFs are stored as received (no rewriting). */
export function prepareEvidenceUpload(bytes: Uint8Array, declaredType: string): EvidenceVerdict {
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (bytes.length > MAX_EVIDENCE_BYTES) return { ok: false, problem: 'too_large' };
  const real = sniff(bytes);
  if (!real) return { ok: false, problem: 'type_unsupported' };
  if (real !== declaredType) return { ok: false, problem: 'type_mismatch' };
  if (real === 'application/pdf') {
    const text = latin1(bytes);
    if (!text.slice(-1024).includes('%%EOF')) return { ok: false, problem: 'corrupt' };
    // Token must end at a PDF name boundary so e.g. "/JSON" is not confused with "/JS".
    if (ACTIVE_PDF_TOKENS.some((t) => new RegExp(`${t.replace('/', '\\/')}(?![A-Za-z0-9])`).test(text))) return { ok: false, problem: 'active_content' };
    return { ok: true, bytes, contentType: real };
  }
  const cleaned = stripImageMetadata(bytes, real);
  if (!cleaned) return { ok: false, problem: 'corrupt' };
  // Only a header that cannot be read is refused: a scan may legitimately be larger or smaller than any display slot's limits.
  const shape = validateImageUpload(cleaned, real, 'reward_image');
  if (!shape.ok && shape.problem === 'corrupt') return { ok: false, problem: 'corrupt' };
  if (cleaned.length > MAX_EVIDENCE_BYTES) return { ok: false, problem: 'too_large' };
  return { ok: true, bytes: cleaned, contentType: real };
}
