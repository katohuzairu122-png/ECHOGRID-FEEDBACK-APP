import { NextResponse } from 'next/server';
import { API_BASE_URL } from '@/lib/api-client';
import { onCashierHost } from '@/lib/cashier/host-guard';
import { isCredentialShaped } from '@/lib/kiosk-terminal-session';

/**
 * CCP-FINAL-04: thin same-origin relay for the kiosk terminal screen. It forwards the terminal credential (as `Authorization: Kiosk <credential>`) and the scan
 * body to the API's `/kiosk/checkin` and nothing else: no cookies, no staff or cashier token, and the credential is never logged or echoed. The reply is always
 * HTTP 200 with the API's status and stable code so the screen can classify it. Not served on the cashier-only origin.
 */
export const dynamic = 'force-dynamic';

const reply = (body: { status: number; code?: string; displayRef?: string }) => NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request): Promise<NextResponse> {
  if (await onCashierHost()) return new NextResponse(null, { status: 404 });
  const header = request.headers.get('x-kiosk-credential') ?? '';
  if (!isCredentialShaped(header)) return reply({ status: 401, code: 'UNAUTHORIZED' });
  const body = (await request.json().catch(() => null)) as { customerQrToken?: unknown; nonce?: unknown } | null;
  if (!body || typeof body.customerQrToken !== 'string' || typeof body.nonce !== 'string') return reply({ status: 422, code: 'KIOSK_INVALID' });
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/kiosk/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Kiosk ${header.trim()}` },
      body: JSON.stringify({ customerQrToken: body.customerQrToken, nonce: body.nonce }),
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as { data?: { displayRef?: string }; error?: { code?: string } } | null;
    return reply({ status: res.status, ...(json?.error?.code ? { code: json.error.code } : {}), ...(res.status === 201 && typeof json?.data?.displayRef === 'string' ? { displayRef: json.data.displayRef } : {}) });
  } catch {
    return reply({ status: 503, code: 'UNREACHABLE' });
  }
}
