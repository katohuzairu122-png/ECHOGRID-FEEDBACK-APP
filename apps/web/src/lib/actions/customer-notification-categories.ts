'use server';

import { CUSTOMER_NOTIFICATION_CATEGORY_KEYS } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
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
    return { saved: true };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: 'unavailable' };
  }
}
