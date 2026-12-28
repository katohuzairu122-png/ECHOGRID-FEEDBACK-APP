import 'server-only';
import { ApiError, apiFetch } from '@/lib/api-client';

export interface TransitionHistoryRow { id: string; programmeId: string; at: string; impactDigest: string | null; outstandingPoints: number | null; availableEntitlements: number | null }
export type TransitionState = { enabled: false } | { enabled: true; mfa: { enrolled: boolean; available: boolean }; history: TransitionHistoryRow[] };

/** D12-TRANSITION-FINAL-R02: whether the replacement runtime is open for this caller. Any refusal (not an Owner, control closed, API unavailable) reads as closed, never as an error page. */
export async function loadTransitionState(businessId: string): Promise<TransitionState> {
  try {
    const r = await apiFetch<{ enabled: boolean; mfa?: { enrolled: boolean; available: boolean }; history?: TransitionHistoryRow[] }>('/loyalty/transitions', { businessId });
    return r.enabled && r.mfa ? { enabled: true, mfa: { enrolled: r.mfa.enrolled, available: r.mfa.available }, history: r.history ?? [] } : { enabled: false };
  } catch (error) {
    if (error instanceof ApiError) return { enabled: false };
    throw error;
  }
}
