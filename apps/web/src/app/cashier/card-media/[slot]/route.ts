import { NextResponse, type NextRequest } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { signedAttributionHeadersSafe } from '@/lib/cashier/client-attribution';
import { requireCashierOrigin } from '@/lib/cashier/host-guard';
import { isSameOriginRequest } from '@/lib/cashier/refresh-guard';
import { getCashierAccessToken, getCashierContext } from '@/lib/cashier/session';

const SLOTS = new Set(['logo', 'background', 'product']);
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const privateHeaders = { 'Cache-Control': 'private, no-store' };
const notFound = () => new NextResponse(null, { status: 404, headers: privateHeaders });

/** Read one published image for the member just scanned; no credential, account detail, or asset identifier in the URL. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slot: string }> }): Promise<NextResponse> {
  await requireCashierOrigin();
  const { slot } = await params;
  if (!SLOTS.has(slot) || !isSameOriginRequest(request)) return notFound();
  const [context, accessToken] = await Promise.all([getCashierContext(), getCashierAccessToken()]);
  if (!context || !accessToken) return notFound();

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return notFound();
  const { customerQrToken, businessId, branchId } = body as Record<string, unknown>;
  if (typeof customerQrToken !== 'string' || customerQrToken.length < 1 || customerQrToken.length > 4096
    || businessId !== context.businessId || branchId !== context.branchId) return notFound();

  try {
    const upstream = await fetch(`${API_BASE_URL}/api/v1/loyalty/actions/resolve-customer?cardMediaSlot=${slot}`, {
      method: 'POST', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(7000),
      headers: {
        ...await signedAttributionHeadersSafe(),
        Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json',
        'X-Business-Id': context.businessId, ...(context.branchId ? { 'X-Branch-Id': context.branchId } : {}),
      },
      body: JSON.stringify({ customerQrToken }),
    });
    const type = upstream.headers.get('content-type') ?? '';
    if (!upstream.ok || !IMAGE_TYPES.has(type)) return notFound();
    return new NextResponse(upstream.body, { headers: {
      ...privateHeaders, 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  } catch {
    return notFound();
  }
}
