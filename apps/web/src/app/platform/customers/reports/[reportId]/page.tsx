import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { shortRef, type AccountReportDetail } from '@/lib/account-reports';
import { ReportReviewForm } from './review-form';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';

/** MASTER-02a: one report as case evidence with its review state and (while open) the review form. Administrators only. */
export default async function AccountReportDetailPage({ params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  const user = await getCurrentUser();
  if (user?.platformRole !== 'admin') notFound();
  const [t, format] = await Promise.all([getTranslations('platform.customers.reports'), getFormatter()]);
  let report: AccountReportDetail;
  try {
    report = await apiFetch<AccountReportDetail>(`/platform/customers/reports/${reportId}`, { cache: 'no-store' });
  } catch (err) {
    if (err instanceof ApiError && [400, 404].includes(err.status)) notFound();
    throw err;
  }
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/platform/customers/reports" className="text-sm text-brand-700 underline underline-offset-4">{t('backToQueue')}</Link>
        <h1 className="mt-2 text-2xl font-semibold text-neutral-900">{t('detailTitle')}</h1>
        <p className="text-sm text-neutral-500">{t('privacyNote')}</p>
      </div>
      <Card data-testid="account-report-detail">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-3">
            {t(`reason.${report.reasonCode}`)}
            <Badge variant={report.status === 'open' ? 'warning' : 'success'}>{t(`status.${report.status}`)}</Badge>
          </CardTitle>
          <CardDescription>{t('submitted', { date: when(report.createdAt) })}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="text-xs font-medium text-neutral-500">{t('reporterNote')}</p>
            <p className="whitespace-pre-wrap text-neutral-900">{report.reason}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('businessLabel')}</p>
            <p className="text-neutral-900">{shortRef(report.businessId)}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('accountLabel')}</p>
            <p className="text-neutral-900">{shortRef(report.accountId)}</p>
          </div>
          {report.purchaseEventId && (
            <div>
              <p className="text-xs font-medium text-neutral-500">{t('purchaseLabel')}</p>
              <p className="text-neutral-900">{shortRef(report.purchaseEventId)}</p>
            </div>
          )}
        </CardContent>
      </Card>
      <Card data-testid="account-report-resolution">
        <CardHeader>
          <CardTitle>{t('resolutionTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {report.status === 'open' ? (
            <>
              <p className="mb-3 text-neutral-600">{t('resolutionOpen')}</p>
              <ReportReviewForm reportId={report.id} />
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <p className="font-medium text-neutral-900">{t(`status.${report.status}`)}{report.reviewedAt ? ` · ${when(report.reviewedAt)}` : ''}</p>
              {report.reviewReason && <p className="whitespace-pre-wrap text-neutral-700">{report.reviewReason}</p>}
              <p className="text-xs text-neutral-500">{t('closedNote')}</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
