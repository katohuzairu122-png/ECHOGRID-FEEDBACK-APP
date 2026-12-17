'use server';

import { MAX_POINTS_ADJUSTMENT } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch, ApiError } from '@/lib/api-client';
import { revalidatePath } from 'next/cache';

export type WelcomeGiftState = { points?: number; error?: 'invalid' | 'unavailable' | 'alreadyGiven' | 'failed' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Explicit confirmation, server-selected tenant, and one committed grant per account.
 * No success is reported from a speculative client state. */
export async function grantWelcomeGift(businessId: string, eventId: string, _previous: WelcomeGiftState, form: FormData): Promise<WelcomeGiftState> {
  const active = await getActiveBusiness();
  if (!active || active.id !== businessId || !UUID.test(eventId)) return { error: 'unavailable' };
  const value = form.get('points');
  const points = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(points) || points < 1 || points > MAX_POINTS_ADJUSTMENT || form.get('confirm') !== 'yes') {
    return { error: 'invalid' };
  }
  try {
    const result = await apiFetch<{ points: number; replayed: boolean }>(`/notifications/member-enrollments/${eventId}/welcome-gift`, {
      method: 'POST', businessId: active.id, body: JSON.stringify({ points, confirm: true }),
    });
    if (result?.points !== points || typeof result.replayed !== 'boolean') return { error: 'failed' };
    revalidatePath('/dashboard/notifications');
    return { points: result.points };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'WELCOME_GIFT_ALREADY_GRANTED') return { error: 'alreadyGiven' };
      if ([403, 404, 409].includes(error.status)) return { error: 'unavailable' };
      if (error.status === 422) return { error: 'invalid' };
    }
    return { error: 'failed' };
  }
}
