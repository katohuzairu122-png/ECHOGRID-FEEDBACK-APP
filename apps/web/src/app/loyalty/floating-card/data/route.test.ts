import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const { credentials, MockApiError } = vi.hoisted(() => ({
  credentials: vi.fn(),
  MockApiError: class extends Error { constructor(public status: number) { super(); } },
}));
vi.mock('@/lib/customer-session', () => ({ getCompatibleCustomerCredentials: credentials }));
vi.mock('@/lib/api-client', () => ({
  API_BASE_URL: 'https://api.test',
  ApiError: MockApiError,
  parseEnvelope: async (response: Response) => {
    if (response.status === 401) throw new MockApiError(401);
    return (await response.json()).data;
  },
}));

function request(qr = false, scope?: string, companion = true) {
  const headers = new Headers({ 'x-tentaship-card-nonce': 'ab'.repeat(16) });
  if (companion) headers.set('x-tentaship-floating-card', '1');
  if (scope !== undefined) headers.set('x-tentaship-card-scope', scope);
  return new Request(`https://test/loyalty/floating-card/data?qr=${qr ? 1 : 0}`, { headers });
}

const reply = (data: unknown) => Response.json({ success: true, data });

describe('Android floating-card read boundary', () => {
  const network = vi.fn();
  beforeEach(() => {
    vi.stubEnv('CUSTOMER_FLOAT_ANDROID_ENABLED', 'true');
    vi.stubGlobal('fetch', network);
    network.mockReset();
    credentials.mockReset().mockResolvedValue({ kind: 'rotating', accessToken: 'customer-bearer' });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('is off by default and inaccessible from an ordinary navigation', async () => {
    expect((await GET(request(false, undefined, false))).status).toBe(404);
    vi.stubEnv('CUSTOMER_FLOAT_ANDROID_ENABLED', '');
    expect((await GET(request())).status).toBe(404);
    expect(network).not.toHaveBeenCalled();
  });

  it('rejects legacy or missing credentials and an initial QR request', async () => {
    expect((await GET(request(true))).status).toBe(400);
    credentials.mockResolvedValue({ kind: 'legacy', accessToken: 'legacy' });
    expect((await GET(request())).status).toBe(401);
    expect(network).not.toHaveBeenCalled();
  });

  it('checks the account without projecting profile or business data', async () => {
    network.mockResolvedValueOnce(reply({ email: 'private@email.test', name: 'Private Name', points: 120 }));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await response.text();
    expect(html).toMatch(/"scope":"[a-f0-9]{64}","qr":null/);
    expect(html).not.toMatch(/Private Name|private@email.test|customer-bearer|businesses|points|rewards/);
    expect(network.mock.calls[0]?.[0]).toContain('/profile');
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('rejects an account change before reading and never issues QR after revocation', async () => {
    network.mockResolvedValueOnce(reply({}));
    const html = await (await GET(request())).text();
    const scope = /"scope":"([a-f0-9]+)"/.exec(html)?.[1] ?? 'missing';
    credentials.mockResolvedValueOnce({ kind: 'rotating', accessToken: 'another-account' });
    expect((await GET(request(true, scope))).status).toBe(401);
    expect(network).toHaveBeenCalledTimes(1);
    network.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await GET(request(true, scope))).status).toBe(401);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('does not follow an unexpected upstream redirect or expose its target', async () => {
    network.mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: 'https://redirect.invalid/' } }));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(response.headers.has('location')).toBe(false);
    expect(await response.text()).not.toContain('redirect.invalid');
    expect(network).toHaveBeenCalledTimes(1);
    expect(network.mock.calls[0]?.[1]?.redirect).toBe('manual');
  });

  it('uses the existing signed QR endpoint on explicit reveal only', async () => {
    network.mockResolvedValueOnce(reply({}));
    const html = await (await GET(request())).text();
    const scope = /"scope":"([a-f0-9]+)"/.exec(html)?.[1] ?? 'missing';
    network.mockResolvedValueOnce(reply({ token: 'signed-demo', expiresAt: '2026-12-13T00:00:00.000Z', business: 'do-not-project' }));
    const rendered = await (await GET(request(true, scope))).text();
    expect(rendered).toContain('signed-demo');
    expect(rendered).not.toContain('do-not-project');
    expect(network).toHaveBeenCalledTimes(2);
    expect(network.mock.calls[1]?.[0]).toContain('/customer-qr');
    expect(new Headers(network.mock.calls[1]?.[1]?.headers).get('authorization')).toBe('Bearer customer-bearer');
  });
});
