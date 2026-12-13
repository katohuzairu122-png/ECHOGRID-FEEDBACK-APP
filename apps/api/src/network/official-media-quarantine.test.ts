import { describe, expect, it } from 'vitest';
import { FakeR2Bucket } from '../assets/r2-asset-store';
import { OfficialMediaQuarantine } from './official-media-quarantine';

const scope = { authorUserId: '11111111-1111-4111-8111-111111111111', revisionId: '22222222-2222-4222-8222-222222222222', contentDigest: 'a'.repeat(64) };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(300), ...u32(300), 8, 6, 0, 0, 0]), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
const request = (bytes = png, type = 'image/png') => new Request('https://test.invalid', { method: 'POST', body: bytes as unknown as BodyInit, headers: { 'content-type': type } });

describe('private official media quarantine', () => {
  it('keeps exact sanitized bytes in private quarantine; restaging identical bytes is idempotent', async () => {
    const bucket = new FakeR2Bucket();
    const storage = new OfficialMediaQuarantine(bucket);
    const first = await storage.stage(scope, request());
    expect(first).toMatchObject({ contentType: 'image/png', readyForPublication: false, checksum: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(await storage.stage(scope, request())).toEqual(first);
    expect(bucket.objects.size).toBe(1);
    const read = await storage.read(scope, first.checksum);
    expect(read).toMatchObject(first);
    expect(read?.bytes.byteLength).toBe(first.byteSize);
  });

  it('isolates author, revision and draft digest, even when the checksum is known', async () => {
    const storage = new OfficialMediaQuarantine(new FakeR2Bucket());
    const saved = await storage.stage(scope, request());
    for (const other of [
      { ...scope, authorUserId: '33333333-3333-4333-8333-333333333333' },
      { ...scope, revisionId: '44444444-4444-4444-8444-444444444444' },
      { ...scope, contentDigest: 'b'.repeat(64) },
    ]) expect(await storage.read(other, saved.checksum)).toBeNull();
    await expect(storage.read({ ...scope, revisionId: '../unsafe' }, saved.checksum)).rejects.toMatchObject({ code: 'INVALID_KEY' });
  });

  it('rejects corrupted bytes or forged metadata rather than returning a reference', async () => {
    const bucket = new FakeR2Bucket();
    const storage = new OfficialMediaQuarantine(bucket);
    const saved = await storage.stage(scope, request());
    const object = [...bucket.objects.values()][0]!;
    object.bytes[0] = 0;
    await expect(storage.read(scope, saved.checksum)).rejects.toMatchObject({ code: 'INTEGRITY' });
    object.bytes[0] = 0x89;
    object.custom!.state = 'published';
    await expect(storage.read(scope, saved.checksum)).rejects.toMatchObject({ code: 'INTEGRITY' });
  });

  it('does not store rejected input or silently succeed on a provider error', async () => {
    const bucket = new FakeR2Bucket();
    const storage = new OfficialMediaQuarantine(bucket);
    await expect(storage.stage(scope, request(new Uint8Array([1, 2]), 'video/mp4'))).rejects.toMatchObject({ code: 'MEDIA_INVALID' });
    expect(bucket.objects.size).toBe(0);
    bucket.failNext = true;
    await expect(storage.stage(scope, request())).rejects.toMatchObject({ code: 'PROVIDER' });
    expect(bucket.objects.size).toBe(0);
  });
});
