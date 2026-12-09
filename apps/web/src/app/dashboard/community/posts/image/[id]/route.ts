import { NextResponse, type NextRequest } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { getAccessToken } from '@/lib/session';
import { getActiveBusinessQuiet } from '@/lib/business';

/**
 * COMMUNITY-POST-02: the business's own preview of a picture attached to one of its posts. Same-origin so the browser can show it; the staff bearer token and
 * the active business are attached here for exactly one API path (the tenant-scoped, checksum-verified post image route). A UUID is the only input; only an
 * image is returned, private and nosniff; any failure is a plain 404. Customers never reach this route.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  if (!UUID.test(id)) return notFound();
  const [token, business] = await Promise.all([getAccessToken(), getActiveBusinessQuiet()]);
  if (!token || !business) return notFound();
  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE_URL}/api/v1/network/business-posts/images/${id}`, { headers: { Authorization: `Bearer ${token}`, 'X-Business-Id': business.id } });
  } catch {
    return notFound();
  }
  const type = (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!upstream.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(type)) return notFound();
  return new NextResponse(upstream.body, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
