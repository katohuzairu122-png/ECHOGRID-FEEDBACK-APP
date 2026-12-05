import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

/**
 * Same-origin image proxy for approved customer post media: the browser cannot send the customer token itself, so this route attaches the session
 * and streams the API's bytes. Only a 22-character handle is accepted; anything else (or any non-image answer) is a plain 404.
 */
export async function GET(_request: Request, context: { params: Promise<{ handle: string }> }): Promise<Response> {
  const { handle } = await context.params;
  const token = await getCustomerToken();
  if (!HANDLE.test(handle) || !token) return new Response('Not found', { status: 404, headers: noStore });
  const upstream = await fetch(`${API_BASE_URL}/api/v1/community/media/${handle}/content`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
  const type = upstream?.headers.get('content-type') ?? '';
  if (!upstream || !upstream.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return new Response('Not found', { status: 404, headers: noStore });
  return new Response(upstream.body, { status: 200, headers: { ...noStore, 'Content-Type': type, 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
