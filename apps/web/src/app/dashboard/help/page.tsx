import { HelpCenter } from '@/components/guidance/help-center';
import { isQualityReportsWebEnabled } from '@/lib/quality-workspace';

/** UGS-01G: Help & Tutorials for the business workspace (staff, managers and cashiers). Tutorials shown are those the layout marked eligible. */
export default function BusinessHelpPage() {
  return <HelpCenter supportHref="/support" reportHref={isQualityReportsWebEnabled() ? '/dashboard/reports' : null} />;
}
