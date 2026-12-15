import { governanceGroups, loadOverview, OverviewPage, type GovernanceData } from '../department-overview';

export default async function EnforcementOverviewPage() {
  const data = await loadOverview<GovernanceData>('governance');
  return <OverviewPage titleKey="enforcement" groups={data ? governanceGroups(data) : null} />;
}
