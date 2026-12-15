import { communicationsGroups, loadOverview, OverviewPage, type CommunicationsData } from '../department-overview';

export default async function CommunicationsOverviewPage() {
  const data = await loadOverview<CommunicationsData>('communications');
  return <OverviewPage titleKey="communications" groups={data ? communicationsGroups(data) : null} />;
}
