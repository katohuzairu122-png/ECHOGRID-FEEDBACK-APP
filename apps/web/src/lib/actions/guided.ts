'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

export type ReminderActionState = { error?: true };
const WORKFLOWS = ['survey', 'loyalty_programme', 'communication_campaign', 'feedback_form'] as const;

/** GUIDED-UX-01D phase 2: snooze or dismiss the caller's own in-app reminder. The API re-checks authority; nothing but the workflow key is sent. */
export async function setReminderAction(workflow: string, action: 'snooze' | 'dismiss'): Promise<ReminderActionState> {
  if (!(WORKFLOWS as readonly string[]).includes(workflow) || (action !== 'snooze' && action !== 'dismiss')) return { error: true };
  const business = await getActiveBusiness();
  if (!business) return { error: true };
  try {
    await apiFetch('/guided/unfinished/reminder', { method: 'POST', businessId: business.id, body: JSON.stringify({ workflow, action }) });
  } catch {
    return { error: true };
  }
  revalidatePath('/dashboard/overview');
  return {};
}
