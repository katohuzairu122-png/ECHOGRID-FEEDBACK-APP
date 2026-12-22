import Link from 'next/link';
import { getActiveBusiness } from '@/lib/business';
import { StaffQrMenu } from './staff-qr-menu';
import { apiFetch } from '@/lib/api-client';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/platform';
import { LoyaltySubnav } from '../loyalty-subnav';
import { BusinessAvatar } from '@/components/rich-content/business-avatar';
import { getBusinessLogoUrl } from '@/lib/business-logo';

export default async function StaffQrPage() {
  const business = await getActiveBusiness();
  if (!business) {
    const errors = await getTranslations('dashboard.surveys.errors');
    return <p>{errors('noBusiness')}</p>;
  }
  const t = await getTranslations('loyalty.staff.serve');
  const user = await getCurrentUser();
  const logoUrl = await getBusinessLogoUrl(business.id);
  const contexts = await apiFetch<{ branchId: string | null; branchName: string | null }[]>(
    `/businesses/${business.id}/action-contexts`,
    { cache: 'no-store' },
  );
  return (
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <LoyaltySubnav />
      <header className="flex flex-col items-center space-y-1 text-center">
        <BusinessAvatar name={business.name} logoUrl={logoUrl} size={72} alt={business.name} />
        <p className="text-sm text-neutral-500">{t('loggedInAs')}</p>
        <h1 className="text-3xl font-bold">{business.name}</h1>
        {user && <p className="text-sm text-neutral-600">{user.fullName}</p>}
        <p className="pt-2 text-sm text-neutral-600">{t('scanHint')}</p>
        <p className="sr-only">{t('title')}. {t('subtitle')}</p>
      </header>
      <div data-guide="serve-menu"><StaffQrMenu contexts={contexts} /></div>
      <p className="text-center text-sm">
        <Link href="/dashboard/cashier" className="underline">{t('cashierAppLink')}</Link>
      </p>
    </section>
  );
}
