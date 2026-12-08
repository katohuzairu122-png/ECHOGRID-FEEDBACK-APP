import { NextResponse } from 'next/server';
import { customerApiFetch } from '@/lib/customer-api-client';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

/** Unread reward notifications for the customer menu badge. Any failure, including being signed out, answers "none": a badge must never break a page. */
export async function GET(): Promise<NextResponse> {
  try {
    const summary = await customerApiFetch<{ unread?: unknown }>('/loyalty/me/notifications/unread-count', { cache: 'no-store' });
    return NextResponse.json({ unread: Math.max(0, Math.floor(Number(summary.unread) || 0)) }, { headers });
  } catch {
    return NextResponse.json({ unread: 0 }, { headers });
  }
}
