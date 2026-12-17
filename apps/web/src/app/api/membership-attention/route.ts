import { NextResponse } from 'next/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusinessQuiet } from '@/lib/business';
import { parseMemberEnrollmentAttention } from '@/lib/member-enrollment-attention';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(): Promise<NextResponse> {
  try {
    const business = await getActiveBusinessQuiet();
    if (!business) return NextResponse.json(null, { status: 403, headers });
    const data = parseMemberEnrollmentAttention(await apiFetch<unknown>('/notifications/member-enrollments', {
      businessId: business.id, cache: 'no-store',
    }), business.id);
    return NextResponse.json(data, { status: data ? 200 : 503, headers });
  } catch (error) {
    const status = error instanceof ApiError && (error.status === 401 || error.status === 403) ? error.status : 503;
    return NextResponse.json(null, { status, headers });
  }
}
