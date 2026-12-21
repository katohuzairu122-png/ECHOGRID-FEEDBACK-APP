'use client';

import { useTranslations } from 'next-intl';
import { ActivationDialog } from './activation-dialog';
import { ScanBusinessCard } from '@/app/loyalty/dashboard/scan-business-card';

/** The existing QR route owns disclosure, consent and enrollment. The guide
 * must not enroll from a typed business name or manufacture membership success. */
export function CustomerActivation({ scope }: { scope: string }) {
  const t = useTranslations();
  return <ActivationDialog scope={scope} step={1} total={3} title={t('loyalty.customer.wallet.title')}>
    <p>{t('loyalty.customer.wallet.emptyDescription')}</p>
    <ScanBusinessCard />
    <a className="text-sm underline" href="/loyalty/join">{t('loyalty.customer.joinHub.searchLabel')}</a>
    <p className="text-sm">{t('loyalty.customer.joinHub.findBody')}</p>
  </ActivationDialog>;
}
