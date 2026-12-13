import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createCustomerMediaRoutes } from './community-customer-media.routes';

const ME = '11111111-1111-4111-8111-111111111111';
const H = 'A'.repeat(22);
function app(enabled: boolean) {
  const service = {
    listOwn: vi.fn(async () => [{ postHandle: H, handle: H, state: 'pending' }]),
    upload: vi.fn(async () => ({ handle: H, state: 'pending' })), removeOwn: vi.fn(async () => ({ removed: true })),
    content: vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' })),
  };
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/m', createCustomerMediaRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ service: service as never }) }));
  return { a, service };
}
const put = (a: Hono, path: string, bytes: Uint8Array, type = 'image/png') =>
  a.fetch(new Request(`https://t/m${path}`, { method: 'PUT', body: bytes, headers: { 'content-type': type, 'content-length': String(bytes.length) } }), {} as never, {} as never);

describe('customer media routes', () => {
  it('404 while the control is off, before any service call', async () => {
    const { a, service } = app(false);
    expect((await put(a, `/posts/${H}`, new Uint8Array([1]))).status).toBe(404);
    expect((await a.fetch(new Request(`https://t/m/${H}/content`), {} as never, {} as never)).status).toBe(404);
    expect((await a.fetch(new Request('https://t/m/mine'), {} as never, {} as never)).status).toBe(404);
    expect(service.listOwn).not.toHaveBeenCalled();
    expect(service.upload).not.toHaveBeenCalled();
  });
  it('lists only via the session customer, ignoring client identity parameters', async () => {
    const { a, service } = app(true);
    const response = await a.fetch(new Request('https://t/m/mine?customerId=other'), {} as never, {} as never);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(service.listOwn).toHaveBeenCalledWith(ME);
  });
  it('uploads as the session customer and serves content with hardened headers', async () => {
    const { a, service } = app(true);
    expect((await put(a, `/posts/${H}`, new Uint8Array([1, 2, 3]))).status).toBe(201);
    expect(service.upload).toHaveBeenCalledWith(ME, H, expect.any(Uint8Array), 'image/png');
    const r = await a.fetch(new Request(`https://t/m/${H}/content`), {} as never, {} as never);
    expect(r.status).toBe(200);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.headers.get('cache-control')).toBe('private, no-store');
  });
  it('refuses a missing length and an oversize declaration before reading the body', async () => {
    const { a, service } = app(true);
    const noLen = await a.fetch(new Request(`https://t/m/posts/${H}`, { method: 'PUT', body: new Uint8Array([1]), headers: { 'content-type': 'image/png' } }), {} as never, {} as never);
    expect([411, 422]).toContain(noLen.status === 201 ? 0 : noLen.status);
    const big = await a.fetch(new Request(`https://t/m/posts/${H}`, { method: 'PUT', body: new Uint8Array([1]), headers: { 'content-type': 'image/png', 'content-length': String(50 * 1024 * 1024) } }), {} as never, {} as never);
    expect(big.status).toBe(422);
    expect(service.upload).not.toHaveBeenCalled();
  });
});
