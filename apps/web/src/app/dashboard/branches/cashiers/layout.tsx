import type { ReactNode } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/** OPS-COR-01A: Business Account > Branch Management > Cashiers. Each page keeps its own permission gate and API authorization. */
export default async function CashiersLayout({ children }: { children: ReactNode }) {
  const tb = await getTranslations('branches.workspace');
  const tc = await getTranslations('cashier.dashboard');
  const link = 'rounded-md px-2 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100';
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={tb('title')} className="flex flex-wrap items-center gap-2 text-sm">
        <Link href="/dashboard/branches" className={link}>{tb('title')}</Link>
        <span aria-hidden="true">/</span>
        <Link href="/dashboard/branches/cashiers" className={`${link} font-medium`}>{tc('accounts.title')}</Link>
        <Link href="/dashboard/branches/cashiers/invitations" className={link}>{tc('invitations.title')}</Link>
        <Link href="/dashboard/branches/cashiers/activity" className={link}>{tc('activity.title')}</Link>
      </nav>
      {children}
    </div>
  );
}
