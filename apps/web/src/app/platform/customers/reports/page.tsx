import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { shortRef, type AccountReportQueueRow } from '@/lib/account-reports';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';

/** MASTER-02a: the open account-report queue. Platform administrators only (the API enforces it again); disabled when LOYALTY_ACCOUNT_REPORTS_ENABLED is off. */
export default async function AccountReportQueuePage({ searchParams }: { searchParams?: Promise<{ reason?: string }> } = {}) {
  const user = await getCurrentUser();
  if (user?.platformRole !== 'admin') notFound();
  const [t, format, tw] = await Promise.all([getTranslations('platform.customers.reports'), getFormatter(), getTranslations('platform.console.ws')]);
  const reasonFilter = (await searchParams)?.reason ?? '';
  let rows: AccountReportQueueRow[] | null = [];
  try {
    rows = await apiFetch<AccountReportQueueRow[]>('/platform/customers/reports/queue', { cache: 'no-store' });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) rows = null;
    else throw err;
  }
  // ADMIN-UX-01F: filter by report type. Rows carry only the reason code and a short business reference, so the reporter stays anonymous.
  const reasons = rows ? [...new Set(rows.map((r) => r.reasonCode))] : [];
  const visible = rows ? rows.filter((r) => !reasonFilter || r.reasonCode === reasonFilter) : rows;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-neutral-900">{t('queueTitle')}</h1>
        <p className="text-xs text-neutral-600">{t('privacyNote')}</p>
      </div>
      {reasons.length > 1 && (
        <form method="get" className="flex flex-wrap items-end gap-2" data-testid="account-reports-filter">
          <label className="flex flex-col text-xs font-medium text-neutral-700">
            {tw('reasonFilter')}
            <select name="reason" defaultValue={reasonFilter} className="mt-1 min-h-11 rounded-md border border-neutral-300 bg-transparent px-2 text-sm">
              <option value="">{tw('reasonAll')}</option>
              {reasons.map((reason) => <option key={reason} value={reason}>{t(`reason.${reason}`)}</option>)}
            </select>
          </label>
          <button type="submit" className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium">{tw('apply')}</button>
        </form>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t('queueListTitle')}</CardTitle>
          <CardDescription>{t('queueListDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {visible === null ? (
            <p role="status" className="text-sm text-neutral-600" data-testid="account-reports-disabled">{t('disabled')}</p>
          ) : visible.length === 0 ? (
            <p className="text-sm text-neutral-600" data-testid="account-reports-empty">{t('queueEmpty')}</p>
          ) : (
            <ul className="divide-y" data-testid="account-reports-queue">
              {visible.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center min-h-12 justify-between gap-3 py-2">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-neutral-900">{t(`reason.${r.reasonCode}`)}</span>
                    <span className="text-xs text-neutral-500">{t('businessRef', { ref: shortRef(r.businessId) })} · {format.dateTime(new Date(r.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="warning">{t('status.open')}</Badge>
                    <Link href={`/platform/customers/reports/${r.id}`} className="text-sm font-medium text-brand-700 underline underline-offset-4">{t('open')}</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
