import Link from 'next/link';
import { getActiveBusiness } from '@/lib/business';
import { StaffQrMenu } from './staff-qr-menu';
import { apiFetch } from '@/lib/api-client';
import { getTranslations } from 'next-intl/server';
import { PageTutorial } from '@/components/guidance/page-tutorial';
import { guidanceScope } from '@/lib/guidance/scope';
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
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <header className="space-y-1 text-center">
        <p className="text-sm text-neutral-500">{t('loggedInAs')}</p>
        <h1 className="text-3xl font-bold">{business.name}</h1>
        {user && <p className="text-sm text-neutral-600">{user.fullName}</p>}
        <p className="pt-2 text-sm text-neutral-600">{t('scanHint')}</p>
        <p className="sr-only">{t('title')}. {t('subtitle')}</p>
      </header>
      {user && <PageTutorial topic="serveCustomers" scope={await guidanceScope("staff", user.id, business.id)} />}
      <div data-ugs-topic="serveCustomers"><StaffQrMenu contexts={contexts} /></div>
      <p className="text-center text-sm">
        <Link href="/dashboard/cashier" className="underline">{t('cashierAppLink')}</Link>
      </p>
    </section>
  );
}
