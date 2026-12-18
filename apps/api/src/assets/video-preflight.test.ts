import { describe, expect, it } from 'vitest';
import { MAX_VIDEO_PREFLIGHT_BYTES, preflightStudioVideo, preflightVideo } from './video-preflight';

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((x) => x.charCodeAt(0));
const box = (type: string, ...payload: number[][]): number[] => {
  const data = payload.flat();
  return [...u32(data.length + 8), ...ascii(type), ...data];
};
const full = [0, 0, 0, 0];
const time = (type: string, ticks: number) => box(type, full, u32(0), u32(0), u32(1000), u32(ticks));
const make = (movie = 10000, track = movie, media = track, samples = media, extra: number[] = []) => new Uint8Array([
  ...box('ftyp', ascii('isom'), u32(0)),
  ...box('moov', time('mvhd', movie),
    box('trak', box('tkhd', full, u32(0), u32(0), u32(1), u32(0), u32(track)),
      box('mdia', time('mdhd', media), box('hdlr', full, u32(0), ascii('vide')),
        box('minf', box('stbl', box('stts', full, u32(1), u32(1), u32(samples))))))),
  ...box('mdat', [1]), ...extra,
]);

describe('MEDIA-04D: MP4 container preflight (synthetic header fixtures only)', () => {
  it('accepts exactly ten seconds for further trusted decoding, never for publication', () => {
    expect(preflightVideo(make(), 'video/mp4')).toMatchObject({ ok: true, durationMs: 10000, requiresTrustedDecode: true });
  });
  it.each([make(10001), make(9000, 10001), make(9000, 9000, 10001), make(9000, 9000, 9000, 10001)])('rejects duration excess at every timing layer', (file) => {
    expect(preflightVideo(file, 'video/mp4')).toEqual({ ok: false, problem: 'duration_exceeded' });
  });
  it('rejects inconsistent duration, fragmented containers and truncated files', () => {
    for (const bytes of [make(9000, 9000, 9000, 8000), make(9000, 9000, 9000, 9000, box('moof')), make().slice(0, -1)]) {
      expect(preflightVideo(bytes, 'video/mp4')).toEqual({ ok: false, problem: 'invalid_container' });
    }
  });
  it('rejects empty, oversized and unsupported files', () => {
    expect(preflightVideo(new Uint8Array(), 'video/mp4')).toMatchObject({ problem: 'empty' });
    expect(preflightVideo(new Uint8Array(MAX_VIDEO_PREFLIGHT_BYTES + 1), 'video/mp4')).toMatchObject({ problem: 'too_large' });
    expect(preflightVideo(make(), 'video/webm')).toMatchObject({ problem: 'unsupported_type' });
    expect(preflightVideo(new Uint8Array([1, 2, 3]), 'video/mp4')).toMatchObject({ problem: 'invalid_container' });
  });
});

describe('P4E.09A: isolated Studio duration policy', () => {
  it.each([10001, 30000, 60000])('accepts Studio candidate %i ms without widening standard policy', duration => {
    expect(preflightStudioVideo(make(duration), 'video/mp4')).toMatchObject({ok:true,durationMs:duration,requiresTrustedDecode:true});
    expect(preflightVideo(make(duration), 'video/mp4')).toEqual({ok:false,problem:'duration_exceeded'});
  });
  it.each([make(60001),make(60000,60001),make(60000,60000,60001),make(60000,60000,60000,60001)])('rejects excess at every Studio timing layer', file => {
    expect(preflightStudioVideo(file,'video/mp4')).toEqual({ok:false,problem:'duration_exceeded'});
  });
  it('preserves size, type and container restrictions', () => {
    expect(preflightStudioVideo(new Uint8Array(MAX_VIDEO_PREFLIGHT_BYTES+1),'video/mp4')).toMatchObject({problem:'too_large'});
    expect(preflightStudioVideo(make(60000),'video/webm')).toMatchObject({problem:'unsupported_type'});
    expect(preflightStudioVideo(make(60000).slice(0,-1),'video/mp4')).toMatchObject({problem:'invalid_container'});
  });
});
