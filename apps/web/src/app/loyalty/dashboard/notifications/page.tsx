import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/lib/api-error';
import { openRewardNotificationAction } from '@/lib/actions/reward-notifications';
import { CURSOR, getRewardNotifications } from '@/lib/reward-notifications';
import { MarkAllRead } from './mark-all-read';
import { NotificationRow } from './notification-row';

const PAGE = '/loyalty/dashboard/notifications';

/** REWARD-NOTIFY-01: the customer's loyalty inbox and history. Server-rendered; every row belongs to the signed-in customer. */
export default async function RewardNotificationsPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { cursor: raw } = await searchParams;
  const cursor = typeof raw === 'string' && CURSOR.test(raw) ? raw : undefined;
  const [t, format] = await Promise.all([getTranslations('loyalty.customer.rewardNotifications'), getFormatter()]);
  let content;
  let anyUnread = false;
  try {
    const page = await getRewardNotifications(cursor);
    anyUnread = page.items.some((i) => !i.read);
    content = (
      <>
        {page.items.length ? (
          <ul className="grid min-w-0 gap-3" data-testid="reward-notification-list">
            {page.items.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                action={openRewardNotificationAction}
                title={t(`kinds.${item.kind}`)}
                points={item.points ? t('points', { points: format.number(item.points) }) : null}
                unreadLabel={t('unread')}
                when={format.dateTime(new Date(item.occurredAt), 'shortDateTime')}
              />
            ))}
          </ul>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>{t('emptyTitle')}</CardTitle>
              <CardDescription>{t(cursor ? 'emptyPage' : 'emptyDescription')}</CardDescription>
            </CardHeader>
          </Card>
        )}
        {(cursor || page.nextCursor) && (
          <nav aria-label={t('pages')} className="flex justify-between gap-4 text-sm">
            {cursor ? <Link className="underline" href={PAGE}>{t('newest')}</Link> : <span />}
            {page.nextCursor ? <Link className="underline" href={`${PAGE}?cursor=${page.nextCursor}`}>{t('older')}</Link> : null}
          </nav>
        )}
      </>
    );
  } catch (error) {
    if (error instanceof TypeError || (error instanceof ApiError && (error.status === 429 || error.status >= 500))) {
      content = (
        <Card>
          <CardHeader>
            <CardTitle>{t('loadErrorTitle')}</CardTitle>
            <CardDescription>{t('loadErrorDescription')}</CardDescription>
          </CardHeader>
          <CardContent><Link className="underline" href={cursor ? `${PAGE}?cursor=${cursor}` : PAGE}>{t('retry')}</Link></CardContent>
        </Card>
      );
    } else {
      throw error;
    }
  }
  return (
    <div className="flex min-w-0 max-w-3xl flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
          <p className="text-sm text-neutral-600">{t('description')}</p>
        </div>
        <MarkAllRead disabled={!anyUnread} />
      </header>
      {content}
    </div>
  );
}
