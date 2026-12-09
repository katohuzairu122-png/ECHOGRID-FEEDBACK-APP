'use client';

import { useActionState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { refreshUnreadCount } from '@/lib/unread-store';
import { markAllRewardNotificationsReadAction, type RewardNotificationState } from '@/lib/actions/reward-notifications';

const initial: RewardNotificationState = {};

/** "Mark all as read": a plain form that works before hydration; on success the menu badge refreshes at once. */
export function MarkAllRead({ disabled }: { disabled: boolean }) {
  const t = useTranslations('loyalty.customer.rewardNotifications');
  const [state, action, pending] = useActionState(markAllRewardNotificationsReadAction, initial);
  useEffect(() => {
    if (!pending && !state.error) refreshUnreadCount('customer-rewards');
  }, [pending, state]);
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <Button type="submit" variant="secondary" disabled={disabled || pending}>{t('markAllRead')}</Button>
      {state.error ? <p role="alert" className="text-sm text-danger">{t('actionError')}</p> : null}
    </form>
  );
}
