import { accessGroups, loadOverview, OverviewPage, OwnerCard, type AccessData } from '../department-overview';

export default async function AccessOverviewPage() {
  const data = await loadOverview<AccessData>('access');
  return <OverviewPage titleKey="access" groups={data ? accessGroups(data) : null}>{data ? <OwnerCard designated={data.ownerDesignated} /> : null}</OverviewPage>;
}
