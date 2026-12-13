import { customerApiFetch } from '@/lib/customer-api-client';
import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { RecentActivityPanel } from './recent-activity';
import { CustomerQrDisplay } from './customer-qr-display';
export const dynamic = 'force-dynamic';
export default async function CustomerQrPage() {
  const [t, format, qr] = await Promise.all([
    getTranslations('loyalty.customer.qrPage'),
    getFormatter(),
    customerApiFetch<{ token: string; expiresAt: string }>('/loyalty/me/customer-qr', {
      cache: 'no-store',
    }).catch((error: unknown) => {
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
      <div>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-2">{t('instructions')}</p>
        <p className="mt-2 text-sm text-neutral-600">{t('scanningNote')}</p>
      </div>
      <CustomerQrDisplay
        {...qr}
        initialExpiryLabel={format.dateTime(new Date(qr.expiresAt), { dateStyle: 'medium', timeStyle: 'short' })}
      />
      <RecentActivityPanel />
      <Link className="text-sm font-medium underline" href="/loyalty/dashboard/community">
        {t('backToCommunity')}
      </Link>
    </section>
  );
}
