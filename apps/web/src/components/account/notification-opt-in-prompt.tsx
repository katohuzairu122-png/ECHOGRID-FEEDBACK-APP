import Link from 'next/link';
import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import type { CustomerNotificationCategoriesDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { NOTIFICATION_PROMPT_COOKIE } from '@/lib/notification-prompt';
import { dismissNotificationPromptAction } from '@/lib/actions/customer-notification-categories';

/**
 * GCLAP-01E (Owner decision D1): a one-time prompt for customers who have never chosen. Shown only while every optional category is still off and the prompt has
 * not been answered; it changes nothing by itself (default off stays), it only leads to the preferences screen. An unreadable state shows nothing.
 */
export async function NotificationOptInPrompt() {
  if ((await cookies()).get(NOTIFICATION_PROMPT_COOKIE)) return null;
  const categories = await customerApiFetch<CustomerNotificationCategoriesDto>('/loyalty/me/notification-categories', { cache: 'no-store' }).catch((error: unknown) => {
    rethrowControlFlow(error);
    return null;
  });
  if (!categories || categories.optional.some((c) => c.enabled)) return null;
  const t = await getTranslations('loyalty.customer.notificationCategories');
  return (
    <aside className="flex flex-col gap-3 rounded-lg border border-current/20 p-4" data-testid="notification-opt-in-prompt" aria-label={t('intro')}>
      <p className="font-medium">{t('intro')}</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/loyalty/dashboard/profile/notifications" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-500 px-4 font-medium text-emerald-950" data-testid="notification-opt-in-choose">{t('choose')}</Link>
        <form action={dismissNotificationPromptAction}>
          <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-current/30 px-4 font-medium" data-testid="notification-opt-in-dismiss">{t('notNow')}</button>
        </form>
      </div>
    </aside>
  );
}
