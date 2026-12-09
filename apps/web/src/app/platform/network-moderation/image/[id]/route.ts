import { NextResponse, type NextRequest } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { getAccessToken } from '@/lib/session';

/**
 * CP2-04: the moderator's preview of the picture on a SUBMITTED Community post revision. Same-origin so the browser can show it; the staff bearer token is
 * attached here for exactly one API path, which requires the platform `network:moderate` permission (impersonation refused) and serves only revisions that are
 * awaiting review. A UUID is the only input; only an image is returned, private and nosniff; any failure is a plain 404 (the card says the picture is unavailable).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  const token = await getAccessToken();
  if (!UUID.test(id) || !token) return notFound();
  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE_URL}/api/v1/platform/network-moderation/revisions/${id}/image`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  } catch {
    return notFound();
  }
  const type = (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!upstream.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(type)) return notFound();
  return new NextResponse(upstream.body, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
