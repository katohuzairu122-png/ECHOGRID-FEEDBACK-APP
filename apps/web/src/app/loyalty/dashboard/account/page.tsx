import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import type { CustomerProfileDto } from '@/lib/customer-profile';
import { accountHubItems } from './account-hub-items';

export const dynamic = 'force-dynamic';

/** GCLAP-01 block D (roadmap page 07): the customer account as one list. Every row leads to an existing page; nothing is duplicated. */
export default async function CustomerAccountPage() {
  const [t, profileT, account] = await Promise.all([
    getTranslations('loyalty.customer.accountHub'),
    getTranslations('loyalty.customer.profile'),
    customerApiFetch<CustomerProfileDto>('/loyalty/me/profile').catch((error: unknown) => {
      rethrowControlFlow(error);
      return null;
    }),
  ]);
  const labels: Record<string, string> = {
    personal: t('personal'), contact: t('contact'), linked: t('linked'), security: profileT('passwordSecurity'),
    privacy: profileT('privacyPermissions'), notifications: profileT('notifications'), language: profileT('languageRegion'),
    terms: t('terms'), devices: t('devices'), appearance: t('appearance'), help: profileT('helpSupport'), manage: profileT('accountManagement'),
  };
  const items = accountHubItems(isCustomerDeletionWebEnabled());
  // A status that cannot be read is not shown as verified.
  const status = account === null ? null : account.emailVerified || account.phoneVerified ? t('verified') : t('notVerified');
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <div className="rounded-lg border border-current/20 p-4" data-testid="account-profile-card">
        <p className="text-lg font-semibold">{t('profileTitle')}</p>
        {status ? <p className="text-sm">{status}</p> : null}
      </div>
      <Link
        href="/loyalty/dashboard/profile#linked-accounts"
        data-testid="account-switch-to-business"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-current/30 px-4 font-medium"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 11a8 8 0 0 0-14-4M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14 4m2 3v-4h-4" />
        </svg>
        {t('switchToBusiness')}
      </Link>
      <nav aria-label={t('listLabel')}>
        <ul className="divide-y divide-current/10">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.href} data-testid={`account-row-${item.key}`} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words">{labels[item.key]}</span>
                <span aria-hidden="true" className="rtl:rotate-180">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}
