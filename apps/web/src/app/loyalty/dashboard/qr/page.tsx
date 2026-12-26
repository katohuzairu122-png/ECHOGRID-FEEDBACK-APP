import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { RecentActivityPanel } from './recent-activity';
import { CustomerQrDisplay } from './customer-qr-display';
import { NotificationOptInPrompt } from '@/components/account/notification-opt-in-prompt';
import { QrHomeCounters } from './qr-home-counters';
import { qrHomeCounts, type QrHomeCounts } from './qr-home-counts';
export const dynamic = 'force-dynamic';
export default async function CustomerQrPage() {
  const [t, joinBusiness, format, qr, counts] = await Promise.all([
    getTranslations('loyalty.customer.qrPage'),
    getTranslations('loyalty.customer.scanBusiness'),
    getFormatter(),
    customerApiFetch<{ token: string; expiresAt: string }>('/loyalty/me/customer-qr', {
      cache: 'no-store',
    }).catch((error: unknown) => {
      rethrowControlFlow(error);
      return null;
    }),
    // GCLAP-01: counters come from the authoritative wallet; any failure shows them as unavailable, never as zero.
    customerApiFetch<CustomerRewardWalletDto>('/loyalty/me/reward-wallet?offset=0', { cache: 'no-store' })
      .then((wallet): QrHomeCounts | null => qrHomeCounts(wallet))
      .catch((error: unknown) => {
        rethrowControlFlow(error);
        return null;
      }),
  ]);
  if (!qr) {
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-col gap-5" role="alert">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p>{t('loadErrorBody')}</p>
        <div className="flex flex-wrap gap-3">
          <Link className="underline" href="/loyalty/dashboard/qr">
            {t('retry')}
          </Link>
          <Link className="underline" href="/loyalty/dashboard/community">
            {t('backToCommunity')}
          </Link>
        </div>
      </section>
    );
  }
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="text-center">
        <h1 className="text-2xl font-semibold">{t('welcomeTitle')}</h1>
        <p className="mt-1 text-sm">{t('welcomeTagline')}</p>
      </div>
      <CustomerQrDisplay
        {...qr}
        caption={t('showToCashier')}
        initialExpiryLabel={format.dateTime(new Date(qr.expiresAt), { dateStyle: 'medium', timeStyle: 'short' })}
      />
      <QrHomeCounters counts={counts} />
      <Link
        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-current/30 px-4 font-medium"
        href="/loyalty/dashboard/loyalties?guide=activation"
        data-testid="qr-join-business"
      >
        + {joinBusiness('title')}
      </Link>
      <p className="text-sm text-neutral-600">{t('scanningNote')}</p>
      <NotificationOptInPrompt />
      <RecentActivityPanel />
      <Link className="text-sm font-medium underline" href="/loyalty/dashboard/community">
        {t('backToCommunity')}
      </Link>
    </section>
  );
}
