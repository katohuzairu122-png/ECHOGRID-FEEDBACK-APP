/**
 * CCP-04 asset registry: validation of an uploaded business image, from its BYTES.
 *
 * The declared content type is never trusted: the type is sniffed from magic bytes and must match what the client declared. Only PNG, JPEG and WebP
 * are accepted. SVG, GIF and every other type are refused (SVG can carry script; animation is out of scope). Dimensions are read from the file header
 * and checked against per-purpose limits. Pure and deterministic: bytes in, verdict out. No decoding, no I/O, no storage.
 */
export const ASSET_KINDS = ['card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover', 'reward_image', 'illustration', 'post_image'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

const KB = 1024;
const MB = 1024 * KB;
/** OD-34 technical upload limits per purpose (OD-37 tightened card_logo to 1 MB and card_stamp to 512 KB: per-file safety caps, not commercial allowances; nothing was loosened). Verification documents (10 MB) are NOT images and live in their own private registry. */
export const MAX_BYTES_BY_KIND: Readonly<Record<AssetKind, number>> = {
  card_logo: 1 * MB, card_stamp: 512 * KB, card_background: 3 * MB, profile_logo: 2 * MB, profile_cover: 5 * MB, reward_image: 3 * MB, illustration: 3 * MB, post_image: 3 * MB,
};
/** The largest any image may be: the object-store ceiling, so no store accepts more than the biggest approved purpose. */
export const MAX_ASSET_BYTES = 5 * MB;
export const maxBytesFor = (kind: string): number => MAX_BYTES_BY_KIND[kind as AssetKind] ?? 0;
export const KIND_LIMITS: Readonly<Record<AssetKind, { minSide: number; maxSide: number; square: boolean }>> = {
  card_logo: { minSide: 32, maxSide: 1024, square: false },
  card_stamp: { minSide: 32, maxSide: 512, square: true },
  card_background: { minSide: 200, maxSide: 2048, square: false },
  profile_logo: { minSide: 32, maxSide: 1024, square: false },
  profile_cover: { minSide: 400, maxSide: 3200, square: false },
  reward_image: { minSide: 64, maxSide: 2048, square: false },
  illustration: { minSide: 64, maxSide: 2400, square: false },
  post_image: { minSide: 200, maxSide: 3200, square: false },
};

export type ImageProblem = 'empty' | 'too_large' | 'unsupported_type' | 'type_mismatch' | 'corrupt' | 'unknown_kind' | 'too_small' | 'too_big_dimensions' | 'must_be_square';
export type ImageVerdict =
  | { ok: true; contentType: ImageType; byteSize: number; width: number; height: number }
  | { ok: false; problem: ImageProblem };

const fail = (problem: ImageProblem): ImageVerdict => ({ ok: false, problem });
const u16be = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const u32be = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const u24le = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
const ascii = (b: Uint8Array, o: number, s: string) => s.split('').every((ch, i) => b[o + i] === ch.charCodeAt(0));

function sniff(b: Uint8Array): ImageType | null {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 'PNG') && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
  return null;
}

function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || !ascii(b, 12, 'IHDR')) return null;
  return [u32be(b, 16), u32be(b, 20)];
}

function jpegSize(b: Uint8Array): [number, number] | null {
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1]!;
    if (marker === 0xff) { o += 1; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { o += 2; continue; }
    const length = u16be(b, o + 2);
    if (length < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return [u16be(b, o + 7), u16be(b, o + 5)];
    o += 2 + length;
  }
  return null;
}

function webpSize(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  if (ascii(b, 12, 'VP8X')) return [u24le(b, 24) + 1, u24le(b, 27) + 1];
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (ascii(b, 12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return [(b[26]! | (b[27]! << 8)) & 0x3fff, (b[28]! | (b[29]! << 8)) & 0x3fff];
  return null;
}

export function validateImageUpload(bytes: Uint8Array, declaredType: string, kind: string): ImageVerdict {
  if (!(ASSET_KINDS as readonly string[]).includes(kind)) return fail('unknown_kind');
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail('empty');
  if (bytes.length > maxBytesFor(kind)) return fail('too_large');
  const sniffed = sniff(bytes);
  if (sniffed === null) return fail('unsupported_type');
  if (declaredType !== sniffed) return fail('type_mismatch');
  const size = sniffed === 'image/png' ? pngSize(bytes) : sniffed === 'image/jpeg' ? jpegSize(bytes) : webpSize(bytes);
  if (size === null || size[0] < 1 || size[1] < 1) return fail('corrupt');
  const [width, height] = size;
  const limits = KIND_LIMITS[kind as AssetKind];
  if (width < limits.minSide || height < limits.minSide) return fail('too_small');
  if (width > limits.maxSide || height > limits.maxSide) return fail('too_big_dimensions');
  if (limits.square && width !== height) return fail('must_be_square');
  return { ok: true, contentType: sniffed, byteSize: bytes.length, width, height };
}
