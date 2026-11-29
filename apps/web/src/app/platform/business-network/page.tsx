import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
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
  searchParams: Promise<{ purpose?: string | string[]; purposeDetails?: string | string[] }>;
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
  const t = await getTranslations('b2b.moderation');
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
    status: 'open',
    limit: '100',
    purpose: 'abuse_report_review',
    purposeDetails,
  });
  const result = await apiFetch<{ data: Report[] }>(`/platform/b2b/reports?${query}`);
  return (
    <main className="flex flex-col gap-5 p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{t('description')}</p>
      </header>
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
                  {report.reasonCode} · {report.resourceType}
                </p>
                <p className="text-sm text-neutral-600">
                  {report.details || report.targetBusinessId} ·{' '}
                  {new Date(report.createdAt).toLocaleString()}
                </p>
              </div>
              <Link
                href={`/platform/business-network/${report.id}`}
                className="rounded border px-3 py-2 text-sm"
              >
                {t('details')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
