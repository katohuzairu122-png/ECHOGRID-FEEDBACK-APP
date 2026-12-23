import { NextResponse, type NextRequest } from 'next/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { ensureCashierAccess } from '@/lib/cashier/auth-api';
import { getCashierContext } from '@/lib/cashier/session';
import { runInCashierSurface } from '@/lib/cashier/surface';
import { requireCashierOrigin } from '@/lib/cashier/host-guard';
import { parseKioskCheckins, statusFor } from '@/lib/kiosk-checkins';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

/**
 * NGMP-06: recent kiosk check-ins for the Cashier app. Runs under the cashier credentials and the business and branch bound at sign-in: nothing about scope comes
 * from the request, so a cashier cannot ask for another branch. The API independently restricts the signed token to its branch.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  await requireCashierOrigin();
  if (!(await ensureCashierAccess())) return NextResponse.json({ status: 'denied' }, { status: 401, headers });
  const ctx = await getCashierContext();
  if (!ctx) return NextResponse.json({ status: 'denied' }, { status: 401, headers });
  try {
    const body = await runInCashierSurface(() => apiFetch<unknown>('/loyalty/kiosk-checkins', { businessId: ctx.businessId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}), cache: 'no-store', signal: request.signal }));
    const items = parseKioskCheckins(body);
    return items ? NextResponse.json({ status: 'ok', items }, { headers }) : NextResponse.json({ status: 'error' }, { status: 502, headers });
  } catch (error) {
    const code = error instanceof ApiError ? error.status : 503;
    return NextResponse.json({ status: statusFor(code) }, { status: code === 404 || code === 401 || code === 403 ? code : 503, headers });
  }
}
