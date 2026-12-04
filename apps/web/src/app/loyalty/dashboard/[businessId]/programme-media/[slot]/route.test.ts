import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/customer-session', () => ({ getCustomerToken: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ API_BASE_URL: 'http://api.test' }));
import { getCustomerToken } from '@/lib/customer-session';
import { GET } from './route';

const BIZ = '6f0f1c5e-0000-4000-8000-0000000000b1';
const call = (businessId: string, slot: string) => GET({} as never, { params: Promise.resolve({ businessId, slot }) });
const png = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'image/png' } });

describe('OD-37 customer programme media proxy', () => {
  beforeEach(() => { vi.mocked(getCustomerToken).mockResolvedValue('tok'); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('forwards the customer token to exactly the programme media path and returns a private, nosniff image', async () => {
    const fetchMock = vi.fn().mockResolvedValue(png()); vi.stubGlobal('fetch', fetchMock);
    const res = await call(BIZ, 'logo');
    expect(fetchMock).toHaveBeenCalledWith(`http://api.test/api/v1/loyalty/me/accounts/${BIZ}/programme/media/logo`, { headers: { Authorization: 'Bearer tok' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toContain('private');
  });
  it('refuses unknown slots and malformed business ids without calling the API', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    for (const [b, s] of [[BIZ, 'stamp'], [BIZ, '../x'], ['not-a-uuid', 'logo'], [`${BIZ}/../x`, 'logo']] as const) expect((await call(b, s)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('is a plain 404 without a session, on an API error, or when the API does not return an image', async () => {
    vi.mocked(getCustomerToken).mockResolvedValueOnce(undefined);
    expect((await call(BIZ, 'logo')).status).toBe(404);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    expect((await call(BIZ, 'logo')).status).toBe(404);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<svg/>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } })));
    expect((await call(BIZ, 'logo')).status).toBe(404);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect((await call(BIZ, 'logo')).status).toBe(404);
  });
});
