import { NextResponse, type NextRequest } from 'next/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusinessQuiet } from '@/lib/business';
import { onCashierHost } from '@/lib/cashier/host-guard';
import { parseKioskCheckins, statusFor } from '@/lib/kiosk-checkins';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
const SAFE_ID = /^[0-9a-f-]{36}$/i;

/** NGMP-06: recent kiosk check-ins for the staff Serve Customers screen. A thin read-through: the API decides access, branch scope and recency. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (await onCashierHost()) return NextResponse.json({ status: 'unavailable' }, { status: 404, headers });
  try {
    const business = await getActiveBusinessQuiet();
    if (!business) return NextResponse.json({ status: 'denied' }, { status: 403, headers });
    const branch = request.nextUrl.searchParams.get('branchId') ?? '';
    const body = await apiFetch<unknown>('/loyalty/kiosk-checkins', { businessId: business.id, ...(SAFE_ID.test(branch) ? { branchId: branch } : {}), cache: 'no-store', signal: request.signal });
    const items = parseKioskCheckins(body);
    return items ? NextResponse.json({ status: 'ok', items }, { headers }) : NextResponse.json({ status: 'error' }, { status: 502, headers });
  } catch (error) {
    const code = error instanceof ApiError ? error.status : 503;
    return NextResponse.json({ status: statusFor(code) }, { status: code === 404 || code === 401 || code === 403 ? code : 503, headers });
  }
}
