import { MAX_ASSET_BYTES } from './image-validation';

/** MEDIA-04D: a conservative, bounded MP4 container preflight, NOT a decoder or moderation verdict.
 * A file passing this check still needs trusted decode/transcode, metadata removal, checksum-bound
 * review and separately authorised storage before it can be published. Never trust client duration.
 */
export const MAX_VIDEO_SECONDS = 10;
export const MAX_STUDIO_VIDEO_SECONDS = 60;
export type VideoProcessingProfile = 'standard' | 'studio-official';
export const MAX_VIDEO_PREFLIGHT_BYTES = MAX_ASSET_BYTES;
type Problem = 'empty' | 'too_large' | 'unsupported_type' | 'invalid_container' | 'duration_exceeded';
export type VideoPreflight = { ok: false; problem: Problem } | { ok: true; durationMs: number; byteSize: number; contentType: 'video/mp4'; requiresTrustedDecode: true };

type Box = { type: string; start: number; end: number };
class Invalid extends Error {}
class TooLong extends Error {}
function check(test: unknown): asserts test { if (!test) throw new Invalid(); }

export function preflightVideo(bytes: Uint8Array, declaredType: string): VideoPreflight {
  return preflightProfile(bytes, declaredType, MAX_VIDEO_SECONDS);
}

/** Server-only Studio candidate preflight. This is not publication authorization. */
export function preflightStudioVideo(bytes: Uint8Array, declaredType: string): VideoPreflight {
  return preflightProfile(bytes, declaredType, MAX_STUDIO_VIDEO_SECONDS);
}

function preflightProfile(bytes: Uint8Array, declaredType: string, maxSeconds: number): VideoPreflight {
  if (!bytes.byteLength) return { ok: false, problem: 'empty' };
  if (bytes.byteLength > MAX_VIDEO_PREFLIGHT_BYTES) return { ok: false, problem: 'too_large' };
  if (declaredType !== 'video/mp4') return { ok: false, problem: 'unsupported_type' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let boxCount = 0;
  const u32 = (offset: number) => view.getUint32(offset);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  function boxes(start: number, end: number): Box[] {
    const result: Box[] = [];
    while (start < end) {
      check(++boxCount <= 4096 && end - start >= 8);
      let size = u32(start);
      const type = tag(start + 4);
      let header = 8;
      if (size === 1) {
        check(end - start >= 16);
        const large = view.getBigUint64(start + 8);
        check(large <= BigInt(end - start));
        size = Number(large);
        header = 16;
      }
      // Reject unbounded boxes and fragmented/complex container forms rather than guessing.
      check(size >= header && size <= end - start);
      result.push({ type, start: start + header, end: start + size });
      start += size;
    }
    check(start === end);
    return result;
  }
  const one = (items: Box[], type: string) => {
    const matching = items.filter((b) => b.type === type);
    check(matching.length === 1);
    return matching[0]!;
  };
  const children = (b: Box) => boxes(b.start, b.end);
  function timeHeader(b: Box): { scale: number; ticks: bigint } {
    check(b.end - b.start >= 20);
    const v = bytes[b.start];
    check(v === 0 || v === 1);
    check(b.end - b.start >= (v === 1 ? 32 : 20));
    const scale = u32(b.start + (v === 1 ? 20 : 12));
    const ticks = v === 1 ? view.getBigUint64(b.start + 24) : BigInt(u32(b.start + 16));
    check(scale > 0 && ticks > 0n);
    return { scale, ticks };
  }
  function boundedMs(ticks: bigint, scale: number): number {
    check(scale > 0 && ticks > 0n);
    if (ticks > BigInt(scale * maxSeconds)) throw new TooLong();
    return Number((ticks * 1000n + BigInt(scale) - 1n) / BigInt(scale));
  }
  try {
    const root = boxes(0, bytes.byteLength);
    check(root[0]?.type === 'ftyp' && root[0].end - root[0].start >= 8);
    check(!root.some((b) => b.type === 'moof' || b.type === 'mfra' || b.type === 'sidx'));
    check(root.some((b) => b.type === 'mdat' && b.end > b.start));
    const movie = children(one(root, 'moov'));
    check(!movie.some((b) => b.type === 'mvex'));
    const mv = timeHeader(one(movie, 'mvhd'));
    let durationMs = boundedMs(mv.ticks, mv.scale);
    const tracks = movie.filter((b) => b.type === 'trak');
    check(tracks.length >= 1 && tracks.length <= 2);
    let videoTracks = 0;
    let audioTracks = 0;
    for (const track of tracks) {
      const tr = children(track);
      // Edit lists can change presentation duration; this first slice rejects them.
      check(!tr.some((b) => b.type === 'edts'));
      const tk = one(tr, 'tkhd');
      const version = bytes[tk.start];
      check(version === 0 || version === 1);
      check(tk.end - tk.start >= (version === 1 ? 36 : 24));
      const trackTicks = version === 1 ? view.getBigUint64(tk.start + 28) : BigInt(u32(tk.start + 20));
      durationMs = Math.max(durationMs, boundedMs(trackTicks, mv.scale));
      const md = children(one(tr, 'mdia'));
      const mdTime = timeHeader(one(md, 'mdhd'));
      durationMs = Math.max(durationMs, boundedMs(mdTime.ticks, mdTime.scale));
      const hdlr = one(md, 'hdlr');
      check(hdlr.end - hdlr.start >= 12);
      const handler = tag(hdlr.start + 8);
      check(handler === 'vide' || handler === 'soun');
      if (handler === 'vide') videoTracks++;
      else audioTracks++;
      const table = children(one(children(one(md, 'minf')), 'stbl'));
      // Composition time offsets can extend the presentation; defer those files to a trusted decoder.
      check(!table.some((b) => b.type === 'ctts'));
      const stts = one(table, 'stts');
      check(stts.end - stts.start >= 8 && bytes[stts.start] === 0);
      const count = u32(stts.start + 4);
      check(count > 0 && count <= 10000 && stts.end - stts.start === 8 + count * 8);
      let ticks = 0n;
      for (let i = 0; i < count; i++) {
        const n = u32(stts.start + 8 + i * 8);
        const delta = u32(stts.start + 12 + i * 8);
        check(n > 0 && delta > 0);
        ticks += BigInt(n) * BigInt(delta);
        boundedMs(ticks, mdTime.scale);
      }
      check(ticks === mdTime.ticks);
    }
    check(videoTracks === 1 && audioTracks <= 1);
    return { ok: true, durationMs, byteSize: bytes.byteLength, contentType: 'video/mp4', requiresTrustedDecode: true };
  } catch (error) {
    return { ok: false, problem: error instanceof TooLong ? 'duration_exceeded' : 'invalid_container' };
  }
}
