import { loadOverview, operationsGroups, OverviewPage, StatusCard, type OperationsData } from '../department-overview';

export default async function OperationsOverviewPage() {
  const data = await loadOverview<OperationsData>('operations');
  return <OverviewPage titleKey="operations" groups={data ? operationsGroups(data) : null}>{data ? <StatusCard data={data} /> : null}</OverviewPage>;
}
