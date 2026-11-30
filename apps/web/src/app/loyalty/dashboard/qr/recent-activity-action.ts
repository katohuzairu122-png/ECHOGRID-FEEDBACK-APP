'use server';

import { customerApiFetch } from '@/lib/customer-api-client';

export interface RecentActivity {
  purchases: { businessId: string; businessName: string; occurredAt: string; status: 'confirmed' | 'refunded' | 'reversed'; points: number | null; stampRecorded: boolean; progressRecorded: boolean }[];
  rewards: { businessId: string; businessName: string; rewardName: string; earnedAt: string; redeemedAt: string | null; status: 'available' | 'redeemed' | 'expired' | 'reversed' }[];
  handovers: { businessId: string; businessName: string; rewardName: string; confirmedAt: string }[];
}

/** No client-supplied customer, account or business selector. */
export async function readRecentActivity(): Promise<RecentActivity> {
  return customerApiFetch<RecentActivity>('/loyalty/me/recent-activity', { cache: 'no-store' }, '/loyalty/dashboard/qr');
}
