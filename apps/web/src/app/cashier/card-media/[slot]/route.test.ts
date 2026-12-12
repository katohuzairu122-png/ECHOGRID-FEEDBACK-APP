import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/api-client', () => ({ API_BASE_URL: 'https://api.example.test' }));
vi.mock('@/lib/cashier/host-guard', () => ({ requireCashierOrigin: vi.fn() }));
vi.mock('@/lib/cashier/client-attribution', () => ({ signedAttributionHeadersSafe: async () => ({}) }));
vi.mock('@/lib/cashier/session', () => ({
  getCashierAccessToken: async () => 'session-token',
  getCashierContext: async () => ({ businessId: 'business', branchId: 'branch' }),
}));

const origin = 'https://cashier.example.test';
const request = (options: { origin?: string; businessId?: string; branchId?: string; slot?: string } = {}) => {
  const slot = options.slot ?? 'logo';
  return POST(new NextRequest(origin + '/cashier/card-media/' + slot, {
    method: 'POST',
    headers: { Origin: options.origin ?? origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerQrToken: 'signed-qr', businessId: options.businessId ?? 'business', branchId: options.branchId ?? 'branch' }),
  }), { params: Promise.resolve({ slot }) });
};

afterEach(() => vi.unstubAllGlobals());

describe('cashier published card images', () => {
  it('streams only a same-origin, session-scope image without putting the QR in any URL', async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } }));
    vi.stubGlobal('fetch', fetcher);
    const result = await request();
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
    expect(fetcher).toHaveBeenCalledWith('https://api.example.test/api/v1/loyalty/actions/resolve-customer?cardMediaSlot=logo', expect.objectContaining({
      method: 'POST', redirect: 'manual', cache: 'no-store', body: '{"customerQrToken":"signed-qr"}',
      headers: expect.objectContaining({ Authorization: 'Bearer session-token', 'X-Business-Id': 'business', 'X-Branch-Id': 'branch' }),
    }));
  });

  it.each([{ origin: 'https://elsewhere.test' }, { businessId: 'another' }, { branchId: 'another' }, { slot: 'some-asset-id' }])(
    'denies mismatched origin, tenant, branch or slot without contacting the API (%o)',
    async (input) => {
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      expect((await request(input)).status).toBe(404);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('refuses HTML even if the upstream was successful', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<h1>Not an image</h1>', { headers: { 'Content-Type': 'text/html' } })));
    expect((await request()).status).toBe(404);
  });
});
