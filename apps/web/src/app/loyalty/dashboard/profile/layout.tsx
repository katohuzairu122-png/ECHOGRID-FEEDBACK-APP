import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';
import { ProfileTabs, type ProfileTab } from './profile-tabs';

const BASE = '/loyalty/dashboard/profile';

/**
 * PROF-03: "My profile" shell: title, description and the section tabs. Every tab is its own page, so each has its own URL and loads
 * only its own data.
 */
export default async function CustomerProfileLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('loyalty.customer.profile');
  const tabs: ProfileTab[] = [
    { href: BASE, label: t('editTitle') },
    { href: `${BASE}/account`, label: t('accountInformation') },
    { href: `${BASE}/security`, label: t('passwordSecurity') },
    { href: `${BASE}/privacy`, label: t('privacyPermissions') },
    { href: `${BASE}/notifications`, label: t('notifications') },
    { href: `${BASE}/language`, label: t('languageRegion') },
    { href: `${BASE}/help`, label: t('helpSupport') },
    ...(isCustomerDeletionWebEnabled() ? [{ href: `${BASE}/manage`, label: t('accountManagement') }] : []),
  ];
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="mt-1 text-sm text-neutral-600">{t('description')}</p>
      </div>
      <ProfileTabs tabs={tabs} label={t('sectionsLabel')} baseHref={BASE} />
      {children}
    </section>
  );
}
