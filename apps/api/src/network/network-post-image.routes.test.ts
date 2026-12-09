import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';
import { InMemoryAssetStore, sha256Hex } from '../assets/asset-store';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createPostImageRoutes } from './network-post-image.routes';

const H = 'B'.repeat(22);
const BIZ = '22222222-2222-4222-8222-222222222222';
const ASSET = '33333333-3333-4333-8333-333333333333';
const bytes = new Uint8Array([9, 8, 7, 6]);

async function build(opts: { enabled?: boolean; visible?: boolean; stored?: boolean; checksum?: string } = {}) {
  const store = new InMemoryAssetStore();
  const sha = opts.checksum ?? (await sha256Hex(bytes));
  if (opts.stored !== false) await store.put({ businessId: BIZ, assetId: ASSET }, bytes, 'image/png');
  const execute = vi.fn(async () => ({ rows: opts.visible === false ? [] : [{ asset_id: ASSET, business_id: BIZ, sha256: sha, content_type: 'image/png', status: 'ready' }] }));
  const phone = vi.fn(async () => undefined);
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/p', createPostImageRoutes({
    isEnabled: () => opts.enabled !== false, assertVerifiedPhone: phone, open: async () => ({ db: { execute } as never, store }),
  }));
  const get = (handle = H) => a.fetch(new Request(`https://t/p/${handle}/content`), {} as never, {} as never);
  return { get, execute, phone };
}

describe('GET /network/post-images/:handle/content (CP2-03)', () => {
  it('serves an eligible image with hardened, uncacheable headers', async () => {
    const { get } = await build();
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(bytes);
  });
  it('is a generic 404 with the controls closed, before any database work', async () => {
    const { get, execute, phone } = await build({ enabled: false });
    expect((await get()).status).toBe(404);
    expect(execute).not.toHaveBeenCalled();
    expect(phone).not.toHaveBeenCalled();
  });
  it('rejects a malformed handle without touching the database', async () => {
    const { get, execute } = await build();
    expect((await get('not-a-handle')).status).toBe(404);
    expect(execute).not.toHaveBeenCalled();
  });
  it('answers the same 404 for an ineligible post (pending, rejected, withdrawn, other business, removed image)', async () => {
    const { get } = await build({ visible: false });
    const r = await get();
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ code: 'NOT_FOUND' });
  });
  it('falls back to a plain 404 when the registry says ready but the object is missing', async () => {
    expect((await (await build({ stored: false })).get()).status).toBe(404);
  });
  it('never serves bytes that do not match the registry checksum', async () => {
    expect((await (await build({ checksum: 'f'.repeat(64) })).get()).status).toBe(500);
  });
  it('requires the verified-phone check before reading', async () => {
    const { get, phone } = await build();
    await get();
    expect(phone).toHaveBeenCalledWith(expect.anything(), '11111111-1111-4111-8111-111111111111');
  });
});

describe('post images control (CP2-05)', () => {
  it('is closed unless COMMUNITY_POST_IMAGES_ENABLED is exactly "true"', async () => {
    const { isPostImagesEnabled } = await import('./network-flag');
    expect(isPostImagesEnabled({})).toBe(false);
    for (const v of ['false', 'TRUE', '1', ' true', '']) expect(isPostImagesEnabled({ COMMUNITY_POST_IMAGES_ENABLED: v })).toBe(false);
    expect(isPostImagesEnabled({ COMMUNITY_POST_IMAGES_ENABLED: 'true' })).toBe(true);
  });
  it('the production wrangler [vars] never open it', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const toml = readFileSync(resolve(process.cwd(), 'wrangler.toml'), 'utf8');
    expect(toml).not.toMatch(/COMMUNITY_POST_IMAGES_ENABLED/);
  });
});
