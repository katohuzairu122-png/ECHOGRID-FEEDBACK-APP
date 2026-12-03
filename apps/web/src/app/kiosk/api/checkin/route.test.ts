import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api-client', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/cashier/host-guard', () => ({ onCashierHost: vi.fn(async () => false) }));
import { onCashierHost } from '@/lib/cashier/host-guard';
import { POST } from './route';

const cred = `kt_${'a'.repeat(32)}.${'B'.repeat(43)}`;
const req = (headers: Record<string, string>, body: unknown) => new Request('http://x/kiosk/api/checkin', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
afterEach(() => { vi.unstubAllGlobals(); vi.mocked(onCashierHost).mockResolvedValue(false); });

describe('kiosk check-in relay', () => {
  it('rejects a missing or malformed credential without calling the API', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    expect(await (await POST(req({}, { customerQrToken: 't', nonce: 'n' }))).json()).toEqual({ status: 401, code: 'UNAUTHORIZED' });
    expect(await (await POST(req({ 'x-kiosk-credential': 'Bearer abc' }, { customerQrToken: 't', nonce: 'n' }))).json()).toEqual({ status: 401, code: 'UNAUTHORIZED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects a malformed body without calling the API', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    expect((await (await POST(req({ 'x-kiosk-credential': cred }, 'not json'))).json()).status).toBe(422);
    expect((await (await POST(req({ 'x-kiosk-credential': cred }, { customerQrToken: 1, nonce: 'n' }))).json()).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('forwards only the Kiosk authorization and the two body fields, and returns status, code and display reference', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { recorded: true, displayRef: 'ref0123456789abc', secret: 'x' } }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(req({ 'x-kiosk-credential': cred, cookie: 'session=abc', authorization: 'Bearer staff' }, { customerQrToken: 'tok', nonce: 'n'.repeat(16), businessId: 'other' }));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 201, displayRef: 'ref0123456789abc' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api.test/api/v1/kiosk/checkin');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Kiosk ${cred}`);
    expect(Object.keys(headers).map((k) => k.toLowerCase()).sort()).toEqual(['authorization', 'content-type']);
    expect(JSON.parse(String(init.body))).toEqual({ customerQrToken: 'tok', nonce: 'n'.repeat(16) });
  });
  it('passes the API refusal code through without the body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false, error: { code: 'KIOSK_CHECKIN_REFUSED', message: 'x' } }), { status: 404 })));
    expect(await (await POST(req({ 'x-kiosk-credential': cred }, { customerQrToken: 't', nonce: 'n'.repeat(16) }))).json()).toEqual({ status: 404, code: 'KIOSK_CHECKIN_REFUSED' });
  });
  it('reports an unreachable API as 503 and is not served on the cashier origin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await (await POST(req({ 'x-kiosk-credential': cred }, { customerQrToken: 't', nonce: 'n'.repeat(16) }))).json()).toEqual({ status: 503, code: 'UNREACHABLE' });
    vi.mocked(onCashierHost).mockResolvedValue(true);
    expect((await POST(req({ 'x-kiosk-credential': cred }, { customerQrToken: 't', nonce: 'n'.repeat(16) }))).status).toBe(404);
  });
});
