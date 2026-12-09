import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

/**
 * Same-origin image proxy for the pictures of approved business posts (CP2-03): the browser cannot send the customer token itself, so this route attaches
 * the session and streams the API's bytes. The API decides, per request, whether the post is still visible. Only a 22-character handle is accepted; anything
 * else (or any non-image answer) is a plain 404, so the card falls back to text.
 */
export async function GET(_request: Request, context: { params: Promise<{ handle: string }> }): Promise<Response> {
  const { handle } = await context.params;
  const token = await getCustomerToken();
  if (!HANDLE.test(handle) || !token) return new Response('Not found', { status: 404, headers: noStore });
  const upstream = await fetch(`${API_BASE_URL}/api/v1/network/post-images/${handle}/content`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
  const type = upstream?.headers.get('content-type') ?? '';
  if (!upstream || !upstream.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return new Response('Not found', { status: 404, headers: noStore });
  return new Response(upstream.body, { status: 200, headers: { ...noStore, 'Content-Type': type, 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
