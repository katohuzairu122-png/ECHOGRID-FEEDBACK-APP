import { hasCustomerSession } from '@/lib/customer-session';
import { hasSession } from '@/lib/session';
import { isQualityAttachmentsPanelEnabled, isQualityReportsPanelEnabled } from '@/lib/quality-report';
import { ReportIssuePanel } from './report-issue-panel';

/**
 * Renders the panel only when the control is exactly "true". Signed in (cookie presence only; the API verifies on submission): the normal panel. Signed out: the
 * ANONYMOUS panel, which the panel itself shows only on the public-page allow-list (QUALITY-01 batch 6).
 */
export async function ReportIssueMount() {
  if (!isQualityReportsPanelEnabled()) return null;
  const signedIn = (await hasCustomerSession()) || (await hasSession());
  return <ReportIssuePanel anonymous={!signedIn} attachments={signedIn && isQualityAttachmentsPanelEnabled()} />;
}
