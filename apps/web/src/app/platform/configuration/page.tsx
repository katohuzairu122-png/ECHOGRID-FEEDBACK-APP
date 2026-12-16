import { ControlsList, loadOverview, OverviewPage, type ConfigurationData } from '../department-overview';

export default async function ConfigurationOverviewPage() {
  const data = await loadOverview<ConfigurationData>('configuration');
  return <OverviewPage titleKey="configuration" groups={data ? [] : null}>{data ? <ControlsList data={data} /> : null}</OverviewPage>;
}
