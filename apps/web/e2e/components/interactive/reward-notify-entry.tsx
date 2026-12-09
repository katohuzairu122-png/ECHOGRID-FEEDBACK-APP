import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider, useFormatter, useTranslations } from 'next-intl';
import { SuccessConfirmationDialog } from '@/components/loyalty-confirmation/success-confirmation-dialog';
import { NotificationRow } from '@/app/loyalty/dashboard/notifications/notification-row';
import { WorkspaceThemeRoot } from '@/components/workspace/workspace-theme';
import common_en from '../../../messages/en/common.json';
import common_ar from '../../../messages/ar/common.json';
import loyalty_en from '../../../messages/en/loyalty.json';
import loyalty_ar from '../../../messages/ar/loyalty.json';

/** REWARD-NOTIFY-01 browser fixture: the real success dialog and the real inbox rows, hydrated, with synthetic data only. */
const locale = (document.documentElement.lang === 'ar' ? 'ar' : 'en') as 'en' | 'ar';
const messages = { en: { common: common_en, loyalty: loyalty_en }, ar: { common: common_ar, loyalty: loyalty_ar } }[locale];
const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'light' ? 'light' : 'dark';
const view = params.get('view') === 'inbox' ? 'inbox' : params.get('kind') === 'redeemed' ? 'redeemed' : 'rewarded';
const items = [
  { id: '00000000-0000-4000-8000-000000000001', kind: 'points_received', businessId: 'b1', businessName: 'Morning Brew', rewardName: null, points: 50, occurredAt: '2026-12-01T09:30:00.000Z', read: false },
  { id: '00000000-0000-4000-8000-000000000002', kind: 'reward_received', businessId: 'b1', businessName: 'Morning Brew', rewardName: 'Free coffee', points: null, occurredAt: '2026-12-01T09:31:00.000Z', read: false },
  { id: '00000000-0000-4000-8000-000000000003', kind: 'stamp_received', businessId: 'b2', businessName: 'Supercalifragilistic Neighbourhood Coffee Roasters', rewardName: null, points: null, occurredAt: '2026-11-30T10:00:00.000Z', read: true },
  { id: '00000000-0000-4000-8000-000000000004', kind: 'reward_redeemed', businessId: 'b2', businessName: 'Bakery', rewardName: 'Free pastry', points: 250, occurredAt: '2026-11-29T11:00:00.000Z', read: true },
] as const;

function Inbox() {
  const t = useTranslations('loyalty.customer.rewardNotifications');
  const format = useFormatter();
  (window as unknown as { __opened: string[] }).__opened = [];
  return (
    <div className="flex min-w-0 max-w-3xl flex-col gap-5">
      <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
      <ul className="grid min-w-0 gap-3" data-testid="reward-notification-list">
        {items.map((item) => (
          <NotificationRow
            key={item.id}
            item={item}
            action={(f) => { (window as unknown as { __opened: string[] }).__opened.push(String(f.get('id'))); }}
            title={t(`kinds.${item.kind}`)}
            points={item.points ? t('points', { points: item.points }) : null}
            unreadLabel={t('unread')}
            when={format.dateTime(new Date(item.occurredAt), 'shortDateTime')}
          />
        ))}
      </ul>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <WorkspaceThemeRoot theme={theme} className="min-h-screen p-4">
      {view === 'inbox' ? <Inbox /> : <SuccessConfirmationDialog kind={view} outcome={{ n: 1 }} />}
    </WorkspaceThemeRoot>
  </NextIntlClientProvider>,
);
