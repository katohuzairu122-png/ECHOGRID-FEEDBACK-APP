import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { programmeGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { ProgrammeFamilyStart } from '@/components/loyalty-programmes/programme-family-start';

/**
 * TENTASHIP-D12: Tentaship Starter Loyalty, a guided way to start the existing spend-and-earn programme with one reward. The same gate as the programme
 * screen (rewards:manage, business-wide, never a cashier); the API re-checks everything and activation stays Owner-only.
 */
export default async function StarterLoyaltyPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await programmeGate();
  if (blocked) return blocked;
  const [t, tp, overview] = await Promise.all([
    getTranslations('loyalty.starter'),
    getTranslations('loyalty.programmes'),
    apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id }),
  ]);
  const hasActiveProgramme = overview.programmes.some((p) => p.status === 'active');
  return (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
      </header>
      <ProgrammeFamilyStart currency={business.defaultCurrency} hasActiveProgramme={hasActiveProgramme} />
      <Link href="/dashboard/loyalty/programme" className="self-start text-sm font-medium underline">{tp('title')}</Link>
    </div>
  );
}
