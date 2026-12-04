import { NextResponse, type NextRequest } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';

/**
 * OD-37: same-origin delivery of one image of the business's PUBLISHED card design to the signed-in customer's own browser. The browser cannot carry the
 * customer's bearer token to the API, so this handler does, for exactly one API path (the programme media route). Only five slot names and a UUID
 * business id are accepted, nothing else is forwarded, and only an image comes back, private and nosniff. Any failure is a plain 404 so a customer's card
 * simply shows without the image.
 */
const SLOTS = new Set(['logo', 'background', 'product', 'earned_stamp', 'unearned_stamp']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ businessId: string; slot: string }> }): Promise<NextResponse> {
  const { businessId, slot } = await params;
  if (!UUID.test(businessId) || !SLOTS.has(slot)) return notFound();
  const token = await getCustomerToken();
  if (!token) return notFound();
  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE_URL}/api/v1/loyalty/me/accounts/${businessId}/programme/media/${slot}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    return notFound();
  }
  const type = (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!upstream.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(type)) return notFound();
  return new NextResponse(upstream.body, {
    status: 200,
    headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" },
  });
}
