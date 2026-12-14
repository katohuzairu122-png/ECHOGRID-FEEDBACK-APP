import { describe, expect, it } from 'vitest';
import { preflightOfficialMedia } from './official-media-preflight';
import { maxBytesFor } from '../assets/image-validation';

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, payload: number[]) => [...u32(payload.length), ...[...type].map((c) => c.charCodeAt(0)), ...payload, 0, 0, 0, 0];
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(300), ...u32(300), 8, 6, 0, 0, 0]), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
const req = (body: Uint8Array, type = 'image/png', declared = String(body.length)) => new Request('https://test.invalid/media/preflight', { method: 'POST', body: body as unknown as BodyInit, headers: { 'content-type': type, 'content-length': declared } });

describe('official media preparation', () => {
  it('validates and sanitizes an image without claiming it is saved or publishable', async () => {
    const result = await preflightOfficialMedia(req(png));
    expect(result).toMatchObject({ ok: true, kind: 'image', width: 300, height: 300, readyForPublication: false, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(result).not.toHaveProperty('assetId');
    expect(result).not.toHaveProperty('storageKey');
  });
  it('rejects unsupported types, false length and malformed input', async () => {
    await expect(preflightOfficialMedia(req(png, 'image/svg+xml'))).rejects.toMatchObject({ status: 415 });
    await expect(preflightOfficialMedia(req(png, 'image/png', '1'))).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
    await expect(preflightOfficialMedia(req(new Uint8Array([1, 2, 3]), 'video/mp4'))).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
  });
  it('enforces the byte cap even with an understated content length', async () => {
    const oversized = new Uint8Array(maxBytesFor('post_image') + 1);
    await expect(preflightOfficialMedia(req(oversized, 'image/png', '1'))).rejects.toMatchObject({ status: 413, code: 'MEDIA_TOO_LARGE' });
    await expect(preflightOfficialMedia(req(png, 'image/png', String(oversized.length)))).rejects.toMatchObject({ status: 413 });
  });
});
