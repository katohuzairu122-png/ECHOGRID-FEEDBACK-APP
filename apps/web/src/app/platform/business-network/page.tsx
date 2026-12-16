import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { OversightPurposeForm } from './oversight-purpose-form';

type Report = {
  id: string;
  reporterBusinessId: string;
  targetBusinessId: string;
  resourceType: string;
  resourceId: string;
  reasonCode: string;
  details: string | null;
  status: string;
  createdAt: string;
};

export default async function BusinessNetworkReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    purpose?: string | string[];
    purposeDetails?: string | string[];
    offset?: string | string[];
    status?: string | string[];
  }>;
}) {
  const user = await getCurrentUser();
  if (
    !user ||
    !['support', 'admin'].includes(user.platformRole ?? '') ||
    user.impersonatedBy !== null
  )
    notFound();
  const params = await searchParams;
  const purposeDetails =
    typeof params.purposeDetails === 'string' ? params.purposeDetails.trim() : '';
  const statusValues = ['open', 'reviewing', 'resolved', 'dismissed', 'all'] as const;
  const requestedStatus = typeof params.status === 'string' ? params.status : 'open';
  const status = statusValues.includes(requestedStatus as (typeof statusValues)[number]) ? requestedStatus : 'open';
  const requestedOffset = typeof params.offset === 'string' ? Number(params.offset) : 0;
  const offset =
    Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 && requestedOffset <= 10_000
      ? requestedOffset
      : 0;
  const [t, format] = await Promise.all([getTranslations('b2b.moderation'), getFormatter()]);
  const catalogueT = await getTranslations('b2b.catalogue');
  const catalogueAvailable = user.platformRole === 'admin' && await apiFetch('/platform/b2b/catalogue/review?limit=1', { cache: 'no-store' }).then(() => true, () => false);
  // B2B-ACTIVATION-01 (01I): participation set-up workspaces (terms lifecycle and enrollment queue) are platform-admin only.
  const [termsT, enrollT] = await Promise.all([getTranslations('b2b.termsConsole'), getTranslations('b2b.enrollmentQueue')]);
  const setupLinks = user.platformRole === 'admin' ? (
    <nav aria-label={termsT('setupNavigation')} className="flex flex-wrap gap-3">
      <Link href="/platform/business-network/terms" className="rounded border px-3 py-2 text-sm underline">{termsT('title')}</Link>
      <Link href="/platform/business-network/enrollments" className="rounded border px-3 py-2 text-sm underline">{enrollT('title')}</Link>
    </nav>
  ) : null;
  if (
    params.purpose !== 'abuse_report_review' ||
    purposeDetails.length < 10 ||
    purposeDetails.length > 500
  ) {
    return (
      <main className="flex flex-col gap-5 p-4 md:p-8">
        <header>
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="mt-2 text-sm text-neutral-600">{t('description')}</p>
        </header>
        {setupLinks}
        {catalogueAvailable && <Link href="/platform/business-network/catalogue" className="underline">{catalogueT('reviewTitle')}</Link>}
        {user.platformRole === 'support' && (
          <p role="status" className="rounded border p-3">
            {t('supportReadOnly')}
          </p>
        )}
        <OversightPurposeForm
          purpose="abuse_report_review"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewReports')}
          value={purposeDetails}
        />
      </main>
    );
  }
  const query = new URLSearchParams({
    status,
    limit: '50',
    offset: String(offset),
    purpose: 'abuse_report_review',
    purposeDetails,
  });
  const result = await apiFetch<{
    data: Report[];
    page: { limit: number; offset: number; hasMore: boolean };
  }>(`/platform/b2b/reports?${query}`);
  return (
    <main className="flex flex-col gap-5 p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{t('description')}</p>
      </header>
      {setupLinks}
      <nav aria-label={t('oversightNavigation')} className="flex flex-wrap gap-3">
        <Link
          href="/platform/business-network/participations"
          className="rounded border px-3 py-2 text-sm underline"
        >
          {t('participationTitle')}
        </Link>
      </nav>
      {user.platformRole === 'support' && (
        <p role="status" className="rounded border p-3">
          {t('supportReadOnly')}
        </p>
      )}
      <form method="get" className="flex flex-wrap items-end gap-3 rounded border p-3">
        <input type="hidden" name="purpose" value="abuse_report_review" />
        <input type="hidden" name="purposeDetails" value={purposeDetails} />
        <label className="flex flex-col gap-1 text-sm">
          {t('reportStatusFilter')}
          <select name="status" defaultValue={status} className="rounded border px-3 py-2">
            {statusValues.map((value) => <option key={value} value={value}>{t(`status_${value}`)}</option>)}
          </select>
        </label>
        <button type="submit" className="rounded border px-3 py-2 text-sm">{t('applyStatusFilter')}</button>
      </form>
      <details className="rounded border p-3">
        <summary className="cursor-pointer font-medium">{t('changeAccessPurpose')}</summary>
        <OversightPurposeForm
          purpose="abuse_report_review"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewReports')}
          value={purposeDetails}
        />
      </details>
      {!result.data.length ? (
        <p>{t('empty')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {result.data.map((report) => (
            <li key={report.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-medium">
                  <bdi dir="ltr">{report.reasonCode}</bdi> · <bdi dir="ltr">{report.resourceType}</bdi>
                </p>
                <p className="text-sm text-neutral-600">
                  {report.details || report.targetBusinessId} ·{' '}
                  <time dateTime={report.createdAt}>{format.dateTime(new Date(report.createdAt), B2B_AUDIT_TIMESTAMP)}</time>
                </p>
              </div>
              <Link
                href={`/platform/business-network/${report.id}?${new URLSearchParams({ purpose: 'abuse_report_review', purposeDetails, status, offset: String(result.page.offset) })}`}
                className="rounded border px-3 py-2 text-sm"
              >
                {t('details')}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(result.page.offset > 0 || result.page.hasMore) && (
        <nav aria-label={t('reportPagination')} className="flex gap-3">
          {result.page.offset > 0 && (
            <Link
              href={`/platform/business-network?${new URLSearchParams({
                purpose: 'abuse_report_review',
                purposeDetails,
                status,
                offset: String(Math.max(0, result.page.offset - result.page.limit)),
              })}`}
            >
              {t('previousPage')}
            </Link>
          )}
          {result.page.hasMore && result.page.offset < 10_000 && (
            <Link
              href={`/platform/business-network?${new URLSearchParams({
                purpose: 'abuse_report_review',
                purposeDetails,
                status,
                offset: String(result.page.offset + result.page.limit),
              })}`}
            >
              {t('nextPage')}
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
