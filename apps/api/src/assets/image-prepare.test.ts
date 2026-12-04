import { describe, it, expect } from 'vitest';
import { prepareImageUpload } from './image-prepare';
import { stripImageMetadata } from './image-sanitize';
import { maxBytesFor, MAX_ASSET_BYTES } from './image-validation';

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...type.split('').map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const png = (w: number, h: number, extra: number[][] = []) => new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
  ...extra.flat(),
  ...chunk('IDAT', [1, 2, 3]),
  ...chunk('IEND', []),
]);
const text = (s: string) => chunk('tEXt', s.split('').map((c) => c.charCodeAt(0)));

describe('OD-34 limits per purpose', () => {
  it('matches the ruled maximums', () => {
    const MB = 1024 * 1024;
    expect(maxBytesFor('profile_logo')).toBe(2 * MB);
    expect(maxBytesFor('profile_cover')).toBe(5 * MB);
    expect(maxBytesFor('card_background')).toBe(3 * MB);
    expect(maxBytesFor('reward_image')).toBe(3 * MB);
    expect(maxBytesFor('nope')).toBe(0);
    // OD-37 size policy: the card kinds are capped at or below the proposed bounds; none was raised above the approved OD-34 value.
    expect(maxBytesFor('card_logo')).toBe(1 * MB);
    expect(maxBytesFor('card_stamp')).toBe(512 * 1024);
    for (const k of ['card_logo', 'card_stamp', 'card_background', 'reward_image', 'profile_logo', 'profile_cover', 'illustration']) expect(maxBytesFor(k)).toBeLessThanOrEqual(5 * MB);
    expect(MAX_ASSET_BYTES).toBe(5 * MB);
  });
});

describe('metadata stripping', () => {
  it('removes PNG text and EXIF chunks and keeps pixel and colour chunks', () => {
    const src = png(64, 64, [text('Author=Someone'), chunk('eXIf', [1, 2]), chunk('gAMA', [0, 0, 0, 1])]);
    const out = stripImageMetadata(src, 'image/png')!;
    expect(out.length).toBeLessThan(src.length);
    const s = Buffer.from(out).toString('latin1');
    expect(s).not.toContain('tEXt'); expect(s).not.toContain('eXIf');
    expect(s).toContain('gAMA'); expect(s).toContain('IDAT'); expect(s).toContain('IEND');
  });
  it('removes JPEG EXIF (APP1) and comments but keeps ICC', () => {
    const seg = (m: number, d: number[]) => [0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
    const src = new Uint8Array([0xff, 0xd8, ...seg(0xe0, [1, 2, 3]), ...seg(0xe1, [69, 120, 105, 102]), ...seg(0xe2, [9, 9]), ...seg(0xfe, [65]), ...seg(0xda, [0, 0]), 7, 7, 0xff, 0xd9]);
    const out = stripImageMetadata(src, 'image/jpeg')!;
    const markers: number[] = [];
    for (let i = 0; i < out.length - 1; i++) if (out[i] === 0xff && out[i + 1] !== 0 && out[i + 1] !== 0xd8) markers.push(out[i + 1]!);
    expect(markers).toContain(0xe0); expect(markers).toContain(0xe2);
    expect(markers).not.toContain(0xe1); expect(markers).not.toContain(0xfe);
    expect(out.slice(-2)).toEqual(new Uint8Array([0xff, 0xd9]));
  });
  it('drops WebP EXIF and XMP and rewrites the RIFF size', () => {
    const le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    const ck = (id: string, d: number[]) => [...id.split('').map((c) => c.charCodeAt(0)), ...le(d.length), ...d, ...(d.length & 1 ? [0] : [])];
    const body = [...'WEBP'.split('').map((c) => c.charCodeAt(0)), ...ck('VP8X', [0x2c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...ck('VP8 ', [1, 2, 3, 4]), ...ck('EXIF', [5, 6]), ...ck('XMP ', [7, 8])];
    const src = new Uint8Array([...'RIFF'.split('').map((c) => c.charCodeAt(0)), ...le(body.length), ...body]);
    const out = stripImageMetadata(src, 'image/webp')!;
    const s = Buffer.from(out).toString('latin1');
    expect(s).not.toContain('EXIF'); expect(s).not.toContain('XMP '); expect(s).toContain('VP8 ');
    expect(out[4]! | (out[5]! << 8) | (out[6]! << 16)).toBe(out.length - 8);
    expect(out[20]! & 0x0c).toBe(0);
  });
  it('refuses truncated or non-image input', () => {
    expect(stripImageMetadata(png(64, 64).slice(0, 30), 'image/png')).toBeNull();
    expect(stripImageMetadata(new Uint8Array([1, 2, 3]), 'image/gif')).toBeNull();
  });
});

describe('prepareImageUpload', () => {
  it('validates, strips and describes the cleaned bytes', () => {
    const src = png(256, 256, [text('GPS=1,2')]);
    const r = prepareImageUpload(src, 'image/png', 'reward_image');
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.bytes.length).toBeLessThan(src.length); expect(r.verdict.byteSize).toBe(r.bytes.length); }
  });
  it('refuses unknown kinds and mismatched types', () => {
    expect(prepareImageUpload(png(256, 256), 'image/png', 'verification_document').ok).toBe(false);
    expect(prepareImageUpload(png(256, 256), 'image/jpeg', 'reward_image').ok).toBe(false);
  });
});
