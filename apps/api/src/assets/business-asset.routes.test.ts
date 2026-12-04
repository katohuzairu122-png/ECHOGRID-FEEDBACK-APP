import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { FakeR2Bucket } from './r2-asset-store';
import { sha256Hex } from './asset-store';

/**
 * Route behaviour for upload, retrieval and removal. The authentication/permission middleware is replaced by pass-throughs that set the caller's business (their own
 * tests cover them); the registry service is an in-memory stand-in; the bucket is the FakeR2Bucket. What is under test is validation, tenant scoping, storage handling
 * and response hardening.
 */
const mocks = vi.hoisted(() => {
  const rows = new Map<string, Record<string, unknown>>();
  const state = { business: 'biz_aaaaaaaa', removed: [] as string[] };
  class FakeService {
    async registerPending(businessId: string, _u: string, i: { kind: string; sha256: string; verdict: { contentType: string; byteSize: number } }) {
      const id = crypto.randomUUID();
      const row = { id, businessId, kind: i.kind, sha256: i.sha256, contentType: i.verdict.contentType, byteSize: i.verdict.byteSize, status: 'pending' };
      rows.set(id, row);
      return row;
    }
    async findLive(businessId: string, kind: string, sha256: string) { return [...rows.values()].find((r) => r.businessId === businessId && r.kind === kind && r.sha256 === sha256 && r.status !== 'removed') ?? null; }
    async markReady(businessId: string, id: string) { const r = rows.get(id)!; if (r.businessId !== businessId) throw new Error('x'); r.status = 'ready'; return r; }
    async get(businessId: string, id: string) {
      const r = rows.get(id);
      if (!r || r.businessId !== businessId) { const { AppError } = await import('../lib/errors'); throw new AppError('Asset not found.', 404, 'ASSET_NOT_FOUND'); }
      return r;
    }
    async list(businessId: string) { return [...rows.values()].filter((r) => r.businessId === businessId); }
    async remove(businessId: string, id: string) { const r = await this.get(businessId, id); r.status = 'removed'; state.removed.push(id); return r; }
  }
  return { rows, state, FakeService };
});

vi.mock('../db/client', () => ({ createDb: vi.fn(async () => ({ db: {}, close: async () => undefined })) }));
vi.mock('./business-asset.service', () => ({ BusinessAssetService: mocks.FakeService }));
vi.mock('../middleware/authenticate', () => ({ authenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('userId', 'user-1'); await next(); } }));
vi.mock('../middleware/tenant-context', () => ({ resolveTenantContext: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('businessId', mocks.state.business); await next(); } }));
vi.mock('../middleware/require-permission', () => ({ requirePermission: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../middleware/require-business-wide-access', () => ({ requireBusinessWideAccess: async (_c: unknown, next: () => Promise<void>) => next() }));

const { businessAssetRoutes } = await import('./business-asset.routes');
const { errorHandler } = await import('../lib/error-handler');

const app = new Hono<{ Bindings: Bindings }>();
app.route('/assets', businessAssetRoutes);
app.onError(errorHandler);
const ctx = { waitUntil() {}, passThroughOnException() {} } as never;

function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33 + 12 + 12); // IHDR, an IDAT and an IEND chunk (CRCs are not checked: the stripper copies chunks unchanged)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
  b.set([0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0], 33);
  b.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0], 45);
  return b;
}
const post = (env: Partial<Bindings>, body: Uint8Array, kind = 'card_logo', type = 'image/png') =>
  app.fetch(new Request(`https://x.test/assets?kind=${kind}`, { method: 'POST', headers: { 'content-type': type, 'content-length': String(body.byteLength) }, body }), { BUSINESS_ASSETS_ENABLED: 'true', ...env } as never, ctx);

describe('business asset routes', () => {
  let bucket: FakeR2Bucket;
  beforeEach(() => { bucket = new FakeR2Bucket(); mocks.rows.clear(); mocks.state.business = 'biz_aaaaaaaa'; mocks.state.removed.length = 0; });

  it('is a generic 404 unless the flag is exactly "true"', async () => {
    for (const v of [undefined, 'false', 'TRUE', '1']) {
      const res = await app.fetch(new Request('https://x.test/assets'), { BUSINESS_ASSETS_ENABLED: v, ASSET_BUCKET: bucket } as never, ctx);
      expect(res.status).toBe(404);
    }
  });
  it('OD-37: uploading the same picture again for the same purpose returns the existing library item (no second object, no error)', async () => {
    const first = await post({ ASSET_BUCKET: bucket }, png(64, 64), 'card_stamp');
    const second = await post({ ASSET_BUCKET: bucket }, png(64, 64), 'card_stamp');
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(((await second.json()) as { data: { id: string } }).data.id).toBe(((await first.json()) as { data: { id: string } }).data.id);
    expect(bucket.objects.size).toBe(1);
  });
  it('refuses writes with 503 when no bucket is bound, and stores nothing', async () => {
    const res = await post({}, png(64, 64));
    expect(res.status).toBe(503);
    expect(mocks.rows.size).toBe(0);
  });
  it('validates from the bytes: wrong declared type, unsupported type, bad size, bad kind', async () => {
    expect((await post({ ASSET_BUCKET: bucket }, png(64, 64), 'card_logo', 'image/jpeg')).status).toBe(422);
    expect((await post({ ASSET_BUCKET: bucket }, new TextEncoder().encode('<svg onload=alert(1)>'), 'card_logo', 'image/svg+xml')).status).toBe(422);
    expect((await post({ ASSET_BUCKET: bucket }, png(8, 8))).status).toBe(422);
    expect((await post({ ASSET_BUCKET: bucket }, png(64, 64), 'nope')).status).toBe(422);
    const huge = new Request('https://x.test/assets?kind=card_logo', { method: 'POST', headers: { 'content-type': 'image/png', 'content-length': String(3 * 1024 * 1024) }, body: png(64, 64) });
    expect((await app.fetch(huge, { BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket } as never, ctx)).status).toBe(422);
    expect(mocks.rows.size).toBe(0);
    expect(bucket.objects.size).toBe(0);
  });
  it('stores a valid image under the tenant path, registers it ready, and serves it back hardened', async () => {
    const res = await post({ ASSET_BUCKET: bucket }, png(64, 64));
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as { data: { id: string; status: string } };
    expect(data.status).toBe('ready');
    expect([...bucket.objects.keys()]).toEqual([`businesses/biz_aaaaaaaa/assets/${data.id}`]);
    const got = await app.fetch(new Request(`https://x.test/assets/${data.id}/content`), { BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket } as never, ctx);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(got.headers.get('cache-control')).toBe('private, no-store');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(got.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await sha256Hex(new Uint8Array(await got.arrayBuffer()))).toBe(await sha256Hex(png(64, 64)));
  });
  it('another business cannot read the asset', async () => {
    const created = (await (await post({ ASSET_BUCKET: bucket }, png(64, 64))).json()) as { data: { id: string } };
    mocks.state.business = 'biz_bbbbbbbb';
    const res = await app.fetch(new Request(`https://x.test/assets/${created.data.id}/content`), { BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket } as never, ctx);
    expect(res.status).toBe(404);
  });
  it('never serves bytes that do not match the registry checksum', async () => {
    const created = (await (await post({ ASSET_BUCKET: bucket }, png(64, 64))).json()) as { data: { id: string } };
    const key = `businesses/biz_aaaaaaaa/assets/${created.data.id}`;
    // replace the bytes AND their recorded checksum, as a compromised store could: the registry checksum still refuses them
    const other = png(65, 65);
    bucket.objects.set(key, { bytes: other, contentType: 'image/png', custom: { sha256: await sha256Hex(other), businessId: 'biz_aaaaaaaa' } });
    const res = await app.fetch(new Request(`https://x.test/assets/${created.data.id}/content`), { BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket } as never, ctx);
    expect(res.status).toBe(500);
  });
  it('a storage failure on upload leaves no pending registry row behind', async () => {
    bucket.failNext = true;
    const res = await post({ ASSET_BUCKET: bucket }, png(64, 64));
    expect(res.status).toBe(503);
    expect([...mocks.rows.values()].every((r) => r.status === 'removed')).toBe(true);
    expect(bucket.objects.size).toBe(0);
  });
  it('removal marks the row removed and deletes the bytes, and needs explicit confirmation', async () => {
    const created = (await (await post({ ASSET_BUCKET: bucket }, png(64, 64))).json()) as { data: { id: string } };
    const url = `https://x.test/assets/${created.data.id}/remove`;
    const env = { BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket } as never;
    const noConfirm = await app.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), env, ctx);
    expect(noConfirm.status).toBeGreaterThanOrEqual(400);
    expect(bucket.objects.size).toBe(1);
    const res = await app.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"confirm":true}' }), env, ctx);
    expect(res.status).toBe(200);
    expect(bucket.objects.size).toBe(0);
    expect(mocks.state.removed).toContain(created.data.id);
  });
});
