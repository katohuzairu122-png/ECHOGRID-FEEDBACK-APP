import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { API_BASE_URL, ApiError, parseEnvelope } from '@/lib/api-client';
import { getCompatibleCustomerCredentials } from '@/lib/customer-session';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

function result(status: number, data?: unknown) {
  // Encode as inert text for the restricted Android WebView transport.
  const text = data === undefined ? '' : JSON.stringify(data).replace(/[&<>]/g, (c) => (
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'
  ));
  return new Response(`<!doctype html><meta charset="utf-8"><pre id="floating-card">${text}</pre>`, { status, headers });
}

export async function GET(request: Request) {
  if (process.env.CUSTOMER_FLOAT_ANDROID_ENABLED !== 'true' ||
      request.headers.get('x-tentaship-floating-card') !== '1') return result(404);
  const p = new URL(request.url).searchParams;
  const nonce = request.headers.get('x-tentaship-card-nonce') ?? '';
  const offset = p.get('offset') ?? '0';
  const showQr = p.get('qr') === '1';
  if (p.has('qr') && !['0', '1'].includes(p.get('qr') ?? '')) return result(400);
  if (!/^[0-9a-f]{32}$/.test(nonce) || !/^\d{1,5}$/.test(offset)) return result(400);
  const session = await getCompatibleCustomerCredentials();
  if (session.kind !== 'rotating' || !session.accessToken) return result(401);
  const token = session.accessToken;
  const scope = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(`tentaship-floating-card-v1:${nonce}:${token}`))),
  (byte) => byte.toString(16).padStart(2, '0')).join('');
  const expected = request.headers.get('x-tentaship-card-scope');
  if (expected !== null && expected !== scope) return result(401);
  if (showQr && expected === null) return result(400);
  async function fetchCustomer<T>(path: string) {
    const response = await fetch(`${API_BASE_URL}/api/v1/loyalty/me${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(6000),
    });
    // Workers supports manual redirects; never forward a customer bearer to a redirect target.
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      throw new Error('Unexpected loyalty API redirect.');
    }
    return parseEnvelope<T>(response);
  }
  try {
    const wallet = await fetchCustomer<CustomerRewardWalletDto>(`/reward-wallet?offset=${offset}`);
    const businesses = wallet.businesses.map((b) => ({
      id: b.businessId, name: b.name, points: b.points,
      readyRewards: b.offers.filter((offer) => offer.state === 'ready').length,
    }));
    const qr = showQr && businesses.length > 0
      ? await fetchCustomer<{ token: string; expiresAt: string }>('/customer-qr')
      : null;
    return result(200, {
      scope, businesses, qr,
      nextOffset: wallet.hasMore && businesses.length ? Number(offset) + businesses.length : null,
    });
  } catch (error) {
    return result(error instanceof ApiError && [401, 403, 423].includes(error.status) ? 401 : 503);
  }
}
