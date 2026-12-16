import { hasCustomerSession } from '@/lib/customer-session';
import { hasSession } from '@/lib/session';
import { isQualityReportsPanelEnabled } from '@/lib/quality-report';
import { ReportIssuePanel } from './report-issue-panel';

/** Renders the panel only when the control is exactly "true" AND somebody is signed in (cookie presence only; the API verifies on submission). */
export async function ReportIssueMount() {
  if (!isQualityReportsPanelEnabled()) return null;
  if (!(await hasCustomerSession()) && !(await hasSession())) return null;
  return <ReportIssuePanel />;
}
