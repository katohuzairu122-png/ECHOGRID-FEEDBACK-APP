import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../assets/asset-store';
import { FakeR2Bucket } from '../assets/r2-asset-store';
import { OfficialMediaQuarantine } from './official-media-quarantine';
import { screenQuarantinedOfficialMedia, type OfficialMediaProcessor, type OfficialMediaModerator } from './official-media-processing';

const scope = { authorUserId: '11111111-1111-4111-8111-111111111111', revisionId: '22222222-2222-4222-8222-222222222222', contentDigest: 'a'.repeat(64) };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...u32(300), ...u32(300), 8, 6, 0, 0, 0]), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
// Synthetic fixtures and mocked trust adapters exercise orchestration, NOT real decoding or malware screening.
const source = async () => {
  const store = new OfficialMediaQuarantine(new FakeR2Bucket());
  const ref = await store.stage(scope, new Request('https://test.invalid', { method: 'POST', body: png as unknown as BodyInit, headers: { 'content-type': 'image/png' } }));
  return (await store.read(scope, ref.checksum))!;
};
const processor: OfficialMediaProcessor = { normalize: async (input) => ({
  bytes: input.bytes, inputSha256: input.checksum, outputSha256: await sha256Hex(input.bytes), contentType: input.contentType,
  decoded: true, metadataRemoved: true, durationMs: null,
}) };
const moderator: OfficialMediaModerator = { screen: async (input) => ({ checksum: input.checksum, policyVersion: 'synthetic-v1', malware: 'PASS', content: 'PASS' }) };

describe('official media trusted-adapter contract', () => {
  it('requires both adapters and returns checksum-bound evidence, never permission to publish', async () => {
    const staged = await source();
    await expect(screenQuarantinedOfficialMedia(scope, staged)).rejects.toMatchObject({ code: 'MEDIA_PROCESSING_UNAVAILABLE' });
    const result = await screenQuarantinedOfficialMedia(scope, staged, processor, moderator);
    expect(result).toMatchObject({ scope, inputSha256: staged.checksum, outputSha256: staged.checksum, policyVersion: 'synthetic-v1', readyForPublication: false });
  });
  it('rejects altered quarantine bytes and inconsistent processor checksums', async () => {
    const staged = await source();
    const damaged = staged.bytes.slice(); damaged[0] = 0;
    await expect(screenQuarantinedOfficialMedia(scope, { ...staged, bytes: damaged }, processor, moderator)).rejects.toMatchObject({ code: 'MEDIA_PROCESSING_INVALID' });
    const bad: OfficialMediaProcessor = { normalize: async input => ({ ...(await processor.normalize(input)), outputSha256: 'b'.repeat(64) }) };
    await expect(screenQuarantinedOfficialMedia(scope, staged, bad, moderator)).rejects.toMatchObject({ code: 'MEDIA_PROCESSING_INVALID' });
  });
  it('rejects mismatched, blocked, review-required or unavailable screening', async () => {
    const staged = await source();
    const base = await moderator.screen({ bytes: staged.bytes, checksum: staged.checksum, contentType: staged.contentType });
    for (const [decision, code] of [
      [{ ...base, checksum: 'b'.repeat(64) }, 'MEDIA_PROCESSING_INVALID'],
      [{ ...base, malware: 'BLOCKED' as const }, 'MEDIA_SCREENING_NOT_PASSED'],
      [{ ...base, content: 'REVIEW_REQUIRED' as const }, 'MEDIA_SCREENING_NOT_PASSED'],
      [{ ...base, content: 'UNAVAILABLE' as const }, 'MEDIA_PROCESSING_UNAVAILABLE'],
      [{ ...base, content: 'PENDING' as const }, 'MEDIA_MODERATION_PENDING'],
      [{ ...base, malware: 'BLOCKED' as const, content: 'PENDING' as const }, 'MEDIA_SCREENING_NOT_PASSED'],
    ] as const) {
      await expect(screenQuarantinedOfficialMedia(scope, staged, processor, { screen: async () => decision })).rejects.toMatchObject({ code });
    }
  });
});
