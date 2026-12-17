import { NextResponse } from 'next/server';
import { ApiError, apiFetch } from '@/lib/api-client';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

/** The upstream endpoint enforces admin, verification:review and no impersonation. Never return identity or evidence. */
export async function GET(): Promise<NextResponse> {
  try {
    const result = await apiFetch<{ pending?: unknown }>('/platform/business-verifications/queue/count', { cache: 'no-store' });
    const pending = result?.pending;
    if (typeof pending !== 'number' || !Number.isSafeInteger(pending) || pending < 0) {
      return NextResponse.json({ pending: null }, { status: 503, headers });
    }
    return NextResponse.json({ pending }, { headers });
  } catch (error) {
    const status = error instanceof ApiError && (error.status === 401 || error.status === 403) ? error.status : 503;
    return NextResponse.json({ pending: null }, { status, headers });
  }
}
