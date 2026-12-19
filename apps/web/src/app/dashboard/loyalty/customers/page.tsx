import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { DIRECTORY_PAGE_SIZE, DIRECTORY_STATUSES, directoryQuery, pageHref, parseDirectoryParams, type DirectoryEntryDto } from '@/lib/customer-directory';
import { LoyaltySubnav } from '../loyalty-subnav';

/** CONT-03: Loyalty > Customers. A read-only directory of this business's own members: name, status, loyalty balance and confirmed-purchase totals. No contact details. */
export default async function LoyaltyCustomersPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;

  const params = parseDirectoryParams(await searchParams);
  const t = await getTranslations('loyalty.directory');
  const format = await getFormatter();

  let rows: DirectoryEntryDto[];
  try {
    rows = await apiFetch<DirectoryEntryDto[]>(`/crm/customers${directoryQuery(params)}`, { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    // The API answers 404 while CRM_DIRECTORY_ENABLED is off: fail closed with an explicit "not available" state.
    if (error instanceof ApiError && error.status === 404) {
      return (
        <div className="flex flex-col gap-6">
          <header><h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1></header>
          <LoyaltySubnav />
          <p role="status" className="rounded-md border p-4 text-sm" data-testid="directory-unavailable">{t('unavailable')}</p>
        </div>
      );
    }
    throw error;
  }
  const hasNext = rows.length > DIRECTORY_PAGE_SIZE;
  const shown = rows.slice(0, DIRECTORY_PAGE_SIZE);
  const date = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: 'medium' }) : t('never'));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />

      <form method="get" className="flex flex-wrap items-end gap-3" role="search" aria-label={t('searchLabel')}>
        <div className="flex flex-col gap-1">
          <label htmlFor="q" className="text-sm font-medium">{t('search')}</label>
          <input id="q" name="q" defaultValue={params.search} maxLength={60} className="h-10 rounded-md border border-neutral-300 px-3 text-sm" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="status" className="text-sm font-medium">{t('statusLabel')}</label>
          <select id="status" name="status" defaultValue={params.status} className="h-10 rounded-md border border-neutral-300 px-3 text-sm">
            {DIRECTORY_STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
        </div>
        <button type="submit" className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white">{t('apply')}</button>
      </form>

      {shown.length === 0 ? (
        <p className="rounded-md border p-4 text-sm" data-testid="directory-empty">{t('empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="directory-table">
            <caption className="sr-only">{t('title')}</caption>
            <thead>
              <tr className="text-start">
                <th scope="col" className="p-2 text-start">{t('columns.name')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.status')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.joined')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.points')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.purchases')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.spend')}</th>
                <th scope="col" className="p-2 text-start">{t('columns.lastPurchase')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.membershipId} className="border-t">
                  <th scope="row" className="p-2 text-start font-medium">{m.name ?? t('unnamed')}</th>
                  <td className="p-2">{t(`status.${m.status}`)}</td>
                  <td className="p-2">{date(m.joinedAt)}</td>
                  <td className="p-2">{m.loyalty ? m.loyalty.points : '—'}</td>
                  <td className="p-2">{m.purchases.count}</td>
                  <td className="p-2">{m.purchases.total} {business.defaultCurrency}</td>
                  <td className="p-2">{date(m.purchases.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav aria-label={t('paging')} className="flex gap-4 text-sm">
        {params.page > 1 ? <Link href={pageHref(params, params.page - 1)}>{t('previous')}</Link> : null}
        {hasNext ? <Link href={pageHref(params, params.page + 1)}>{t('next')}</Link> : null}
      </nav>
      <p className="text-xs text-neutral-500">{t('note')}</p>
    </div>
  );
}
