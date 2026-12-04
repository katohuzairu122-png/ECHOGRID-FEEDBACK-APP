import { NextResponse, type NextRequest } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { getAccessToken } from '@/lib/session';
import { getActiveBusinessQuiet } from '@/lib/business';

/**
 * OD-37: staff-side preview of one of the business's own uploaded card images in the designer. Same-origin so the browser can show it; the staff bearer token and
 * the active business are attached here, for exactly one API path (the business-asset content route, which is tenant-scoped and checksum-verified). A UUID id is
 * the only input; only an image is returned, private and nosniff; any failure is a plain 404.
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
    upstream = await fetch(`${API_BASE_URL}/api/v1/business-assets/${id}/content`, { headers: { Authorization: `Bearer ${token}`, 'X-Business-Id': business.id } });
  } catch {
    return notFound();
  }
  const type = (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!upstream.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(type)) return notFound();
  return new NextResponse(upstream.body, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
