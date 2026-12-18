import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { shortRef } from '@/lib/account-reports';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';
type Row = { id: string; customerId: string; action: 'warning' | 'limit' | 'suspend' | 'ban'; submittedAt: string };

/** MASTER-02c: submitted sanction appeals, oldest first. Administrators only. Appeals of a sanction you applied are not offered to you. */
export default async function SanctionAppealQueuePage() {
  const user = await getCurrentUser();
  if (user?.platformRole !== 'admin') notFound();
  const [t, format] = await Promise.all([getTranslations('platform.customers.appeals'), getFormatter()]);
  let rows: Row[] | null = [];
  try { rows = await apiFetch<Row[]>('/platform/customers/appeals/queue', { cache: 'no-store' }); }
  catch (err) { if (err instanceof ApiError && err.status === 404) rows = null; else throw err; }
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/platform/customers" className="text-sm text-brand-700 underline underline-offset-4">{t('back')}</Link>
        <h1 className="mt-2 text-2xl font-semibold text-neutral-900">{t('queueTitle')}</h1>
        <p className="text-sm text-neutral-500">{t('privacyNote')}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t('queueListTitle')}</CardTitle>
          <CardDescription>{t('queueListDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {rows === null ? (
            <p role="status" className="text-sm text-neutral-600" data-testid="appeals-disabled">{t('disabled')}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-neutral-600" data-testid="appeals-empty">{t('queueEmpty')}</p>
          ) : (
            <ul className="divide-y" data-testid="appeals-queue">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-neutral-900">{t(`action.${r.action}`)}</span>
                    <span className="text-xs text-neutral-500">{t('customerRef', { ref: shortRef(r.customerId) })} · {format.dateTime(new Date(r.submittedAt), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="warning">{t('status.submitted')}</Badge>
                    <Link href={`/platform/customers/appeals/${r.id}`} className="text-sm font-medium text-brand-700 underline underline-offset-4">{t('open')}</Link>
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
