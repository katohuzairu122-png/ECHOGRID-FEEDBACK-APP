import { getTranslations } from 'next-intl/server';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { requireQualityReportsEnabled, type OwnQualityReport } from '@/lib/quality-workspace';
import { ReportHistory } from '@/components/quality/report-history';

/** The customer's own issue reports. Only status, dates and the team's public message. */
export default async function CustomerReportsPage() {
  requireQualityReportsEnabled();
  const t = await getTranslations('common.reportIssue');
  let reports: OwnQualityReport[] | null = null;
  try { reports = await customerApiFetch<OwnQualityReport[]>('/customer-quality-reports', { cache: 'no-store' }, '/loyalty/dashboard/reports'); } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-neutral-900">{t('history.title')}</h1>
      {reports === null ? <p role="status" className="text-sm text-neutral-700">{t('unavailable')}</p> : <ReportHistory reports={reports} plane="customer" />}
    </div>
  );
}
