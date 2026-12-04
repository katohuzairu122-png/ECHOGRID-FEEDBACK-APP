import { describe, it, expect } from 'vitest';
import { prepareEvidenceUpload, MAX_EVIDENCE_BYTES } from './evidence-validation';
import { R2AssetStore, type R2BucketLike } from '../assets/r2-asset-store';

const enc = (s: string) => new TextEncoder().encode(s);
const pdf = (body = '') => enc(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${body}\ntrailer<<>>\n%%EOF\n`);

describe('OD-34 evidence validation', () => {
  it('accepts a plain PDF and refuses active content', () => {
    expect(prepareEvidenceUpload(pdf(), 'application/pdf').ok).toBe(true);
    for (const t of ['/JavaScript', '/JS', '/Launch', '/EmbeddedFile', '/OpenAction']) {
      expect(prepareEvidenceUpload(pdf(`<<${t} x>>`), 'application/pdf')).toEqual({ ok: false, problem: 'active_content' });
    }
    expect(prepareEvidenceUpload(pdf('/JSON'), 'application/pdf').ok).toBe(true);
  });
  it('refuses empty, oversize, unknown, mismatched and truncated files', () => {
    expect(prepareEvidenceUpload(new Uint8Array(0), 'application/pdf')).toEqual({ ok: false, problem: 'empty' });
    expect(prepareEvidenceUpload(new Uint8Array(MAX_EVIDENCE_BYTES + 1), 'application/pdf')).toEqual({ ok: false, problem: 'too_large' });
    expect(prepareEvidenceUpload(enc('<svg/>'), 'image/svg+xml')).toEqual({ ok: false, problem: 'type_unsupported' });
    expect(prepareEvidenceUpload(pdf(), 'image/png')).toEqual({ ok: false, problem: 'type_mismatch' });
    expect(prepareEvidenceUpload(enc('%PDF-1.4 no end'), 'application/pdf')).toEqual({ ok: false, problem: 'corrupt' });
  });
});

describe('private evidence store', () => {
  const bucket = (): R2BucketLike & { keys: string[] } => {
    const m = new Map<string, { b: Uint8Array; meta: Record<string, string>; ct: string }>();
    return {
      get keys() { return [...m.keys()]; },
      async put(k, v, o) { m.set(k, { b: new Uint8Array(v as Uint8Array), meta: o?.customMetadata ?? {}, ct: o?.httpMetadata?.contentType ?? '' }); },
      async get(k) { const e = m.get(k); return e ? { arrayBuffer: async () => e.b.buffer.slice(0) as ArrayBuffer, customMetadata: e.meta, httpMetadata: { contentType: e.ct } } : null; },
      async head(k) { return m.get(k) ?? null; },
      async delete(k) { m.delete(k); },
    };
  };
  const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', D = 'dddddddd-3333-4333-8333-dddddddddddd';
  it('accepts up to 10 MB and keeps tenants apart', async () => {
    const s = new R2AssetStore(bucket(), MAX_EVIDENCE_BYTES);
    await s.put({ businessId: A, assetId: D }, new Uint8Array(6 * 1024 * 1024).fill(1), 'application/pdf');
    expect(await s.get({ businessId: B, assetId: D })).toBeNull();
    await expect(new R2AssetStore(bucket()).put({ businessId: A, assetId: D }, new Uint8Array(6 * 1024 * 1024).fill(1), 'application/pdf')).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });
});
