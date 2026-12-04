/**
 * OD-34: removes metadata an image does not need to be displayed (EXIF incl. GPS position and camera/owner details, XMP, comments, text chunks, timestamps,
 * Photoshop blocks) before the bytes are hashed and stored. Pure and deterministic: bytes in, bytes out, nothing decoded and no pixel changed. Colour and
 * transparency information that affects how the image looks is kept. Input that cannot be parsed to its end returns null and is refused as corrupt.
 */
const ascii = (b: Uint8Array, o: number, s: string) => s.split('').every((ch, i) => b[o + i] === ch.charCodeAt(0));
const u32be = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const u32le = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** PNG chunks kept: critical ones plus colour, transparency and animation data. Everything else (tEXt, zTXt, iTXt, eXIf, tIME, pHYs, unknown ancillary) is dropped. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'acTL', 'fcTL', 'fdAT']);

function stripPng(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.slice(0, 8)];
  let o = 8;
  let sawEnd = false;
  while (o + 12 <= b.length) {
    const len = u32be(b, o);
    const end = o + 12 + len;
    if (len > 0x7fffffff || end > b.length) return null;
    const type = String.fromCharCode(b[o + 4]!, b[o + 5]!, b[o + 6]!, b[o + 7]!);
    if (PNG_KEEP.has(type)) parts.push(b.slice(o, end));
    o = end;
    if (type === 'IEND') { sawEnd = true; break; }
  }
  return sawEnd ? concat(parts) : null;
}

/** JPEG segments kept: JFIF (APP0), ICC colour profile (APP2) and Adobe colour transform (APP14). APP1 (EXIF/XMP), APP13, comments and other APPn are dropped. */
function stripJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.slice(0, 2)];
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1]!;
    if (marker === 0xff) { o += 1; continue; }
    if (marker === 0xd9) { parts.push(b.slice(o)); return concat(parts); }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { parts.push(b.slice(o, o + 2)); o += 2; continue; }
    const len = (b[o + 2]! << 8) | b[o + 3]!;
    if (len < 2 || o + 2 + len > b.length) return null;
    const keep = !((marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe);
    if (keep) parts.push(b.slice(o, o + 2 + len));
    o += 2 + len;
    if (marker === 0xda) { parts.push(b.slice(o)); return concat(parts); } // entropy-coded data and EOI follow unchanged
  }
  return null;
}

/** WebP: drops the EXIF and XMP chunks, clears their flags in VP8X and rewrites the RIFF size. */
function stripWebp(b: Uint8Array): Uint8Array | null {
  if (b.length < 12) return null;
  const riffEnd = 8 + u32le(b, 4);
  if (riffEnd > b.length || riffEnd < 12) return null;
  const parts: Uint8Array[] = [];
  let o = 12;
  while (o + 8 <= riffEnd) {
    const size = u32le(b, o + 4);
    const padded = size + (size & 1);
    const end = o + 8 + padded;
    if (end > riffEnd) return null;
    const fourcc = String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
      const chunk = b.slice(o, end);
      if (fourcc === 'VP8X' && chunk.length > 8) chunk[8] = chunk[8]! & ~(0x08 | 0x04); // EXIF and XMP flags
      parts.push(chunk);
    }
    o = end;
  }
  if (o !== riffEnd) return null;
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.slice(0, 12));
  out[4] = (body.length + 4) & 255; out[5] = ((body.length + 4) >>> 8) & 255; out[6] = ((body.length + 4) >>> 16) & 255; out[7] = ((body.length + 4) >>> 24) & 255;
  out.set(body, 12);
  return out;
}

export function stripImageMetadata(bytes: Uint8Array, contentType: string): Uint8Array | null {
  if (contentType === 'image/png') return ascii(bytes, 1, 'PNG') ? stripPng(bytes) : null;
  if (contentType === 'image/jpeg') return stripJpeg(bytes);
  if (contentType === 'image/webp') return ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP') ? stripWebp(bytes) : null;
  return null;
}
