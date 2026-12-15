import { loadOverview, OverviewPage, publishingGroups, type PublishingData } from '../department-overview';

export default async function PublishingOverviewPage() {
  const data = await loadOverview<PublishingData>('publishing');
  return <OverviewPage titleKey="publishing" groups={data ? publishingGroups(data) : null} />;
}
