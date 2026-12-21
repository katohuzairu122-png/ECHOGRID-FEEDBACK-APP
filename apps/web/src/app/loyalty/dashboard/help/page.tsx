import { HelpCenter } from '@/components/guidance/help-center';
import { isQualityReportsWebEnabled } from '@/lib/quality-workspace';

/** UGS-01G: Help & Tutorials for the customer account. */
export default function CustomerHelpPage() {
  return <HelpCenter supportHref="/support" reportHref={isQualityReportsWebEnabled() ? '/loyalty/dashboard/reports' : null} />;
}
