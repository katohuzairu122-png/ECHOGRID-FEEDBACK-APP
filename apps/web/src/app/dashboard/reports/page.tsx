import { getTranslations } from 'next-intl/server';
import { loadQuality, requireQualityReportsEnabled, type OwnQualityReport } from '@/lib/quality-workspace';
import { ReportHistory } from '@/components/quality/report-history';

/** The signed-in staff member's own issue reports. Only status, dates and the team's public message. */
export default async function StaffReportsPage() {
  requireQualityReportsEnabled();
  const t = await getTranslations('common.reportIssue');
  const reports = await loadQuality<OwnQualityReport[]>('/staff-quality-reports');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-neutral-900">{t('history.title')}</h1>
      {reports === null ? <p role="status" className="text-sm text-neutral-700">{t('unavailable')}</p> : <ReportHistory reports={reports} plane="staff" />}
    </div>
  );
}
