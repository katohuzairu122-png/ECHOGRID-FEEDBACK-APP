import { describe, expect, it } from 'vitest';
import { MAX_ASSET_BYTES, validateImageUpload } from './image-validation';

const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (w: number, h: number) => new Uint8Array([0x89, ...text('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 1, 1, 0x11, 0]);
const webpX = (w: number, h: number) => new Uint8Array([...text('RIFF'), 30, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255]);

describe('image validation', () => {
  it('accepts a PNG, JPEG and WebP, reading dimensions from the header', () => {
    expect(validateImageUpload(png(256, 128), 'image/png', 'card_logo')).toMatchObject({ ok: true, contentType: 'image/png', width: 256, height: 128 });
    expect(validateImageUpload(jpeg(300, 200), 'image/jpeg', 'card_logo')).toMatchObject({ ok: true, contentType: 'image/jpeg', width: 300, height: 200 });
    expect(validateImageUpload(webpX(640, 360), 'image/webp', 'card_background')).toMatchObject({ ok: true, contentType: 'image/webp', width: 640, height: 360 });
  });
  it('does not trust the declared type', () => {
    expect(validateImageUpload(png(64, 64), 'image/jpeg', 'card_logo')).toEqual({ ok: false, problem: 'type_mismatch' });
  });
  it.each([
    ['svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'), 'image/svg+xml'],
    ['gif', new Uint8Array([...text('GIF89a'), 1, 0, 1, 0]), 'image/gif'],
    ['html', new TextEncoder().encode('<html><script>1</script></html>'), 'text/html'],
  ])('refuses %s', (_name, bytes, type) => {
    expect(validateImageUpload(bytes, type, 'card_logo')).toEqual({ ok: false, problem: 'unsupported_type' });
  });
  it('refuses empty, oversized and corrupt input', () => {
    expect(validateImageUpload(new Uint8Array(), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'empty' });
    expect(validateImageUpload(new Uint8Array(MAX_ASSET_BYTES + 1).fill(1), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'too_large' });
    expect(validateImageUpload(png(64, 64).slice(0, 14), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'corrupt' });
    expect(validateImageUpload(png(0, 64), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'corrupt' });
  });
  it('enforces per-purpose dimensions', () => {
    expect(validateImageUpload(png(16, 16), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'too_small' });
    expect(validateImageUpload(png(2000, 100), 'image/png', 'card_logo')).toEqual({ ok: false, problem: 'too_big_dimensions' });
    expect(validateImageUpload(png(64, 32), 'image/png', 'card_stamp')).toEqual({ ok: false, problem: 'must_be_square' });
    expect(validateImageUpload(png(64, 64), 'image/png', 'card_stamp')).toMatchObject({ ok: true });
    expect(validateImageUpload(png(100, 100), 'image/png', 'card_background')).toEqual({ ok: false, problem: 'too_small' });
  });
  it('refuses an unknown purpose', () => {
    expect(validateImageUpload(png(64, 64), 'image/png', 'avatar')).toEqual({ ok: false, problem: 'unknown_kind' });
  });
});
