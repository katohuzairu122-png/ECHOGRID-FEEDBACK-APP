import { ControlsCard, loadOverview, loyaltyGroups, OverviewPage, type LoyaltyData } from '../department-overview';

export default async function LoyaltyOverviewPage() {
  const data = await loadOverview<LoyaltyData>('loyalty');
  return <OverviewPage titleKey="loyalty" groups={data ? loyaltyGroups(data) : null}>{data ? <ControlsCard controls={data.controls} /> : null}</OverviewPage>;
}
