'use server';

import { CUSTOMER_NOTIFICATION_CATEGORY_KEYS } from '@echo-grid-feedback/shared-types';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { customerApiFetch } from '@/lib/customer-api-client';
import { NOTIFICATION_PROMPT_COOKIE } from '@/lib/notification-prompt';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

export type NotificationCategoriesFormState = { saved?: true; error?: 'unavailable' };

/** GCLAP-01E: saves the customer's own global category choices. Every checkbox that is checked is true; every other known key is false. Unknown form fields are ignored. */
export async function saveNotificationCategoriesAction(
  _previous: NotificationCategoriesFormState,
  formData: FormData,
): Promise<NotificationCategoriesFormState> {
  const categories = Object.fromEntries(CUSTOMER_NOTIFICATION_CATEGORY_KEYS.map((key) => [key, formData.get(key) === 'on']));
  try {
    await customerApiFetch('/loyalty/me/notification-categories', { method: 'PUT', body: JSON.stringify({ categories }) });
    await markNotificationPromptDone(); // a deliberate save also ends the one-time prompt
    return { saved: true };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: 'unavailable' };
  }
}

/** GCLAP-01E (D1): the one-time in-app opt-in prompt is shown until the customer has chosen or dismissed it once, per browser. It never changes a preference. */
const PROMPT_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

async function markNotificationPromptDone(): Promise<void> {
  (await cookies()).set(NOTIFICATION_PROMPT_COOKIE, '1', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: PROMPT_MAX_AGE_SECONDS });
}

export async function dismissNotificationPromptAction(): Promise<void> {
  await markNotificationPromptDone();
  revalidatePath('/loyalty/dashboard/qr');
  revalidatePath('/loyalty/dashboard/loyalties');
}
