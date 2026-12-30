import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyWalletFailure } from '@/lib/loyalty-wallet';
import { ApiError } from '@/lib/api-error';
import { LoyaltyWalletUnavailable } from '../wallet-view';
import { ActivationStatus } from '@/components/guidance/activation-status';
import { CustomerActivation } from '@/components/guidance/customer-activation';
import { getCustomerToken } from '@/lib/customer-session';
import { customerSubject, guidanceScope } from '@/lib/guidance/scope';
import { RewardWalletView, walletHref, walletTab } from './reward-wallet-view';
import { businessQrTarget } from '@/lib/business-qr-target';
import Link from 'next/link';
import { Suspense } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { NotificationOptInPrompt } from '@/components/account/notification-opt-in-prompt';
import { CustomerQrDisplay } from '../qr/customer-qr-display';
import { QrHomeCounters } from '../qr/qr-home-counters';
import { QrHomeCountersStream } from '../qr/qr-home-counters-stream';
import { DeferredRecentActivity } from '../qr/deferred-recent-activity';
import { JoinBusinessPanel } from './join-business-panel';

export const dynamic = 'force-dynamic';

export default async function CustomerLoyaltiesPage({
  searchParams,
}: { searchParams: Promise<{ filter?: string; offset?: string; join?: string }> }) {
  const query = await searchParams;
  const tab = walletTab(query.filter);
  const offset = typeof query.offset === 'string' && /^\d{1,6}$/.test(query.offset) && Number(query.offset) <= 100_000
    ? Number(query.offset)
    : 0;
  // UGS-02: a business's join link (?join=<token>) opens the guide with that business found. Only a well-formed business token is
  // passed on; the API verifies it like a scanned code, and joining still needs the customer's explicit consent.
  const joinTarget = typeof query.join === 'string' ? businessQrTarget(query.join) : null;
  const joinToken = joinTarget ? decodeURIComponent(joinTarget.slice('/loyalty/'.length)) : undefined;
  const loginNext = joinToken ? '/loyalty/dashboard/loyalties?join=' + encodeURIComponent(joinToken) : walletHref(tab, offset);

  try {
    // CX-LOYALTY-UNIFIED-01: the identity QR and the wallet load together. The existing credential endpoint is reused unchanged; if only the QR fails, the cards still show.
    const [t, hub, wallet, qr, format, brand, shell, account] = await Promise.all([
      getTranslations('loyalty.customer.qrPage'),
      getTranslations('loyalty.customer.wallet'),
      customerApiFetch<CustomerRewardWalletDto>(`/loyalty/me/reward-wallet?offset=${offset}`, { cache: 'no-store' }, loginNext),
      customerApiFetch<{ token: string; expiresAt: string }>('/loyalty/me/customer-qr', { cache: 'no-store' }, loginNext).catch((qrError: unknown) => {
        rethrowControlFlow(qrError);
        return null;
      }),
      getFormatter(),
      getTranslations('loyalty.customer.shell'),
      getTranslations('common.workspace'),
      getTranslations('loyalty.customer.accountHub'),
    ]);
    // An API error never produces an onboarding prompt. Only an empty wallet
    // opens automatically; returning customers can choose to join another business.
    const subject = customerSubject(await getCustomerToken());
    const scope = subject ? await guidanceScope('customer', subject) : undefined;
    const member = wallet.businesses.length > 0 || wallet.hasMore || offset > 0;
    return (
      <div className="flex min-w-0 flex-col gap-6">
        {scope && offset === 0 && <ActivationStatus scope={scope} complete={member} />}
        {scope && offset === 0 && <CustomerActivation scope={scope} automatic={!member} joinToken={joinToken} complete={member} />}
        {/* The visible page title is the workspace header; this is the one page heading for assistive technology. */}
        <h1 className="sr-only">{brand('brand')}</h1>
        <section aria-label={t('title')} className="rounded-2xl border border-current/20 bg-current/5 p-4" data-testid="my-qr">
          {qr ? (
            <CustomerQrDisplay
              {...qr} heading caption={t('showToCashier')} note={t('scanningNote')}
              initialExpiryLabel={format.dateTime(new Date(qr.expiresAt), { dateStyle: 'medium', timeStyle: 'short' })}
            />
          ) : (
            <div role="alert" className="space-y-2">
              <p>{t('loadErrorBody')}</p>
              <Link className="underline" href="/loyalty/dashboard/loyalties">{t('retry')}</Link>
            </div>
          )}
        </section>
        <Suspense fallback={<QrHomeCounters counts={null} />}>
          <QrHomeCountersStream />
        </Suspense>
        <JoinBusinessPanel openByDefault={false} />
        <NotificationOptInPrompt />
        <div data-guide="loyalty-wallet"><RewardWalletView wallet={wallet} tab={tab} offset={offset} /></div>
        <DeferredRecentActivity />
        <details className="rounded-lg border border-current/20 px-4 py-3" data-testid="my-loyalty-more">
          <summary className="cursor-pointer font-medium">{shell('more')}</summary>
          <nav aria-label={hub('actionsLabel')} className="mt-2 flex flex-wrap gap-4">
            <Link href="/loyalty/dashboard/settlements" className="text-brand-700 underline">{hub('settlements')}</Link>
            <Link href="/loyalty/dashboard/account" className="text-brand-700 underline">{account('tab')}</Link>
          </nav>
        </details>
      </div>
    );
  } catch (error) {
    rethrowControlFlow(error);
    // A rolling web/API upgrade must show a retry, not pretend the customer has no rewards.
    if ((error instanceof ApiError && error.status === 404) || classifyWalletFailure(error) === 'unavailable') {
      return <LoyaltyWalletUnavailable />;
    }
    throw error;
  }
}
