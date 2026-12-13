import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { OversightPurposeForm } from '../oversight-purpose-form';
import { ReportReviewControls } from '../report-review-controls';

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

type Detail = {
  report: Report;
  resource: null | {
    body?: string;
    reason?: string;
    title?: string;
    description?: string;
    status?: string;
    requesterBusinessId?: string;
    targetBusinessId?: string;
    senderBusinessId?: string;
  };
  auditTrail: {
    data: Array<{
      actorUserId: string | null;
      action: string;
      metadata: { status?: string; reason?: string } | null;
      createdAt: string;
    }>;
    page: { limit: number; offset: number; hasMore: boolean };
  };
};

export default async function BusinessNetworkReportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ reportId: string }>;
  searchParams: Promise<{ purpose?: string | string[]; purposeDetails?: string | string[]; auditOffset?: string | string[]; status?: string | string[]; offset?: string | string[] }>;
}) {
  const { reportId } = await params;
  const user = await getCurrentUser();
  if (
    !user ||
    !['support', 'admin'].includes(user.platformRole ?? '') ||
    user.impersonatedBy !== null
  )
    notFound();
  const queryParams = await searchParams;
  const purposeDetails =
    typeof queryParams.purposeDetails === 'string' ? queryParams.purposeDetails.trim() : '';
  const statusParam = typeof queryParams.status === 'string' ? queryParams.status : 'open';
  const reportStatus = ['open', 'reviewing', 'resolved', 'dismissed', 'all'].includes(statusParam) ? statusParam : 'open';
  const requestedQueueOffset = typeof queryParams.offset === 'string' ? Number(queryParams.offset) : 0;
  const queueOffset = Number.isSafeInteger(requestedQueueOffset) && requestedQueueOffset >= 0 && requestedQueueOffset <= 10_000 ? requestedQueueOffset : 0;
  const requestedAuditOffset = typeof queryParams.auditOffset === 'string' ? Number(queryParams.auditOffset) : 0;
  const auditOffset = Number.isSafeInteger(requestedAuditOffset) && requestedAuditOffset >= 0 && requestedAuditOffset <= 10_000 ? requestedAuditOffset : 0;
  const [t, format, labels] = await Promise.all([getTranslations('b2b.moderation'), getFormatter(), getTranslations('platform.networkReportDetail')]);
  if (
    queryParams.purpose !== 'abuse_report_review' ||
    purposeDetails.length < 10 ||
    purposeDetails.length > 500
  ) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-5 p-4 md:p-8">
        <Link href={reportQueueHref(purposeDetails, reportStatus, queueOffset)} className="text-sm underline">
          <span aria-hidden className="inline-block rtl:rotate-180">←</span>{' '}{t('title')}
        </Link>
        <h1 className="text-2xl font-semibold">{t('details')}</h1>
        {user.platformRole === 'support' && (
          <p role="status" className="rounded border p-3">
            {t('supportReadOnly')}
          </p>
        )}
        <OversightPurposeForm
          purpose="abuse_report_review"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewReport')}
          value={purposeDetails}
        />
      </main>
    );
  }
  let detail: Detail;
  try {
    const query = new URLSearchParams({ purpose: 'abuse_report_review', purposeDetails, limit: '50', auditOffset: String(auditOffset) });
    detail = await apiFetch<Detail>(`/platform/b2b/reports/${reportId}?${query}`);
  } catch {
    notFound();
  }
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 p-4 md:p-8">
      <Link href="/platform/business-network" className="text-sm underline">
        <span aria-hidden className="inline-block rtl:rotate-180">←</span>{' '}{t('title')}
      </Link>
      <h1 className="text-2xl font-semibold">{t('details')}</h1>
      {user.platformRole === 'support' && (
        <p role="status" className="rounded border p-3">
          {t('supportReadOnly')}
        </p>
      )}
      <details className="rounded border p-3">
        <summary className="cursor-pointer font-medium">{t('changeAccessPurpose')}</summary>
        <OversightPurposeForm
          purpose="abuse_report_review"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewReport')}
          value={purposeDetails}
        />
      </details>
      <section className="rounded-xl border p-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-neutral-500">{labels('reason')}</dt>
            <dd><bdi dir="ltr">{detail.report.reasonCode}</bdi></dd>
          </div>
          <div>
            <dt className="text-sm text-neutral-500">{t('status')}</dt>
            <dd><bdi dir="ltr">{detail.report.status}</bdi></dd>
          </div>
          <div>
            <dt className="text-sm text-neutral-500">{labels('reporterBusiness')}</dt>
            <dd><bdi dir="ltr">{detail.report.reporterBusinessId}</bdi></dd>
          </div>
          <div>
            <dt className="text-sm text-neutral-500">{labels('targetBusiness')}</dt>
            <dd><bdi dir="ltr">{detail.report.targetBusinessId}</bdi></dd>
          </div>
        </dl>
        {detail.report.details && (
          <p className="mt-4 whitespace-pre-wrap">{detail.report.details}</p>
        )}
        {detail.resource && (
          <div className="mt-5 rounded bg-neutral-50 p-4">
            <h2 className="font-semibold">{t('reportedContent')}</h2>
            <p className="mt-2 whitespace-pre-wrap">
              {detail.resource.body ??
                detail.resource.description ??
                detail.resource.reason ??
                detail.resource.title ??
                detail.resource.status}
            </p>
          </div>
        )}
        {detail.report.resourceType === 'partnership' && (
          <Link
            href={`/platform/business-network/partnerships/${detail.report.resourceId}?${new URLSearchParams({ purpose: 'partnership_investigation', purposeDetails, reportId: detail.report.id })}`}
            className="mt-5 inline-flex rounded border px-3 py-2 text-sm underline"
          >
            {t('openPartnershipHistory')}
          </Link>
        )}
      </section>
      <section className="rounded-xl border p-5">
        <h2 className="font-semibold">{t('auditHistory')}</h2>
        {!detail.auditTrail.data.length ? (
          <p className="mt-2 text-sm text-neutral-600">{t('noAuditHistory')}</p>
        ) : (
          <ul className="mt-3 divide-y">
            {detail.auditTrail.data.map((item, index) => (
              <li key={`${item.action}-${item.createdAt}-${index}`} className="py-3 text-sm">
                <p>
                  {item.metadata?.status} · {item.metadata?.reason}
                </p>
                <p className="text-neutral-600">
                  <bdi dir="ltr">{item.actorUserId}</bdi> · <time dateTime={item.createdAt}>{format.dateTime(new Date(item.createdAt), B2B_AUDIT_TIMESTAMP)}</time>
                </p>
              </li>
            ))}
          </ul>
        )}
        {(detail.auditTrail.page.offset > 0 || detail.auditTrail.page.hasMore) && (
          <nav aria-label={t('auditHistoryPagination')} className="mt-4 flex gap-3">
            {detail.auditTrail.page.offset > 0 && (
              <Link href={reportAuditHref(reportId, purposeDetails, Math.max(0, detail.auditTrail.page.offset - detail.auditTrail.page.limit))}>
                {t('previousPage')}
              </Link>
            )}
            {detail.auditTrail.page.hasMore && detail.auditTrail.page.offset < 10_000 && (
              <Link href={reportAuditHref(reportId, purposeDetails, detail.auditTrail.page.offset + detail.auditTrail.page.limit)}>
                {t('nextPage')}
              </Link>
            )}
          </nav>
        )}
      </section>
      {user.platformRole === 'admin' &&
        detail.report.status !== 'resolved' &&
        detail.report.status !== 'dismissed' && (
          <section className="rounded-xl border p-5">
            <ReportReviewControls
              reportId={reportId}
              confirmMessage={t('confirmReview')}
              reasonLabel={t('reason')}
              reviewingLabel={t('reviewing')}
              resolvedLabel={t('resolved')}
              dismissedLabel={t('dismissed')}
            />
          </section>
        )}
    </main>
  );
}

function reportAuditHref(reportId: string, purposeDetails: string, offset: number) {
  const query = new URLSearchParams({
    purpose: 'abuse_report_review',
    purposeDetails,
    auditOffset: String(offset),
  });
  return `/platform/business-network/${reportId}?${query}`;
}

function reportQueueHref(purposeDetails: string, status: string, offset: number) {
  return `/platform/business-network?${new URLSearchParams({
    purpose: 'abuse_report_review',
    purposeDetails,
    status,
    offset: String(offset),
  })}`;
}
