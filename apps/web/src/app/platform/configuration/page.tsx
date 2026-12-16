import { ControlsList, loadOverview, OverviewPage, type ConfigurationData } from '../department-overview';
import { ControlCatalogue } from './control-catalogue';

export default async function ConfigurationOverviewPage() {
  const data = await loadOverview<ConfigurationData>('configuration');
  return (
    <>
      <OverviewPage titleKey="configuration" groups={data ? [] : null}>{data ? <ControlsList data={data} /> : null}</OverviewPage>
      {/* PCC-18D: the read-only catalogue of every control and who may change it (nothing is runtime-writable). */}
      <div className="mt-8"><ControlCatalogue /></div>
    </>
  );
}
