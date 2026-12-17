import { NextResponse } from 'next/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { parseRecentRegistrations } from '@/lib/recent-registrations';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

/** Upstream re-resolves the administrator role and denies impersonation on every request. */
export async function GET(): Promise<NextResponse> {
  try {
    const data = parseRecentRegistrations(await apiFetch<unknown>('/platform/businesses/registrations/recent', { cache: 'no-store' }));
    return NextResponse.json(data, { status: data ? 200 : 503, headers });
  } catch (error) {
    const status = error instanceof ApiError && (error.status === 401 || error.status === 403) ? error.status : 503;
    return NextResponse.json(null, { status, headers });
  }
}
