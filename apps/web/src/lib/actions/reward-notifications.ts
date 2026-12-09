'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

/** REWARD-NOTIFY-01 writes. Only the named fields are accepted; the customer always comes from the session and the API enforces ownership. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = '/loyalty/dashboard/notifications';
export type RewardNotificationState = { error?: 'invalid' | 'unavailable' };

function only(form: FormData, allowed: string[]): boolean {
  const keys = [...form.keys()];
  return keys.every((k) => allowed.includes(k) || k.startsWith('$ACTION_')) && new Set(keys).size === keys.length;
}

/** Marks one notification read, then opens the customer's loyalty account for that business. A read failure never blocks opening the account. */
export async function openRewardNotificationAction(form: FormData): Promise<void> {
  const id = String(form.get('id') ?? '');
  const businessId = String(form.get('businessId') ?? '');
  if (!only(form, ['id', 'businessId']) || !UUID.test(id) || !UUID.test(businessId)) redirect(PAGE);
  try {
    await customerApiFetch(`/loyalty/me/notifications/${id}/read`, { method: 'POST' }, PAGE);
  } catch (error) {
    rethrowControlFlow(error);
  }
  revalidatePath(PAGE);
  redirect(`/loyalty/dashboard/${encodeURIComponent(businessId)}`);
}

export async function markAllRewardNotificationsReadAction(_prev: RewardNotificationState, form: FormData): Promise<RewardNotificationState> {
  if (!only(form, [])) return { error: 'invalid' };
  try {
    await customerApiFetch('/loyalty/me/notifications/read-all', { method: 'POST' }, PAGE);
    revalidatePath(PAGE);
    return {};
  } catch (error) {
    rethrowControlFlow(error);
    return { error: 'unavailable' };
  }
}
