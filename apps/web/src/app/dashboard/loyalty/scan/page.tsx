import Link from 'next/link';
import { getActiveBusiness } from '@/lib/business';
import { StaffQrMenu } from './staff-qr-menu';
import { apiFetch } from '@/lib/api-client';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/platform';

export default async function StaffQrPage() {
  const business = await getActiveBusiness();
  if (!business) {
    const errors = await getTranslations('dashboard.surveys.errors');
    return <p>{errors('noBusiness')}</p>;
  }
  const t = await getTranslations('loyalty.staff.serve');
  const user = await getCurrentUser();
  const contexts = await apiFetch<{ branchId: string | null; branchName: string | null }[]>(
    `/businesses/${business.id}/action-contexts`,
    { cache: 'no-store' },
  );
  return (
    // Same screen as the Cashier app: the shared StaffQrMenu in its counter presentation, so the business account and the cashier see one interface.
    <section className="mx-auto min-w-0 max-w-2xl px-4 py-6" data-guide="serve-menu">
      <h1 className="sr-only">{t('title')}. {t('subtitle')}</h1>
      <p className="sr-only">{business.name}{user ? ` · ${user.fullName}` : ''}</p>
      <StaffQrMenu contexts={contexts} presentation="cashier" kioskCheckinsEndpoint="/api/loyalty/kiosk-checkins" />
      <p className="mt-5 text-center text-sm">
        <Link href="/dashboard/cashier" className="underline">{t('cashierAppLink')}</Link>
      </p>
    </section>
  );
}
