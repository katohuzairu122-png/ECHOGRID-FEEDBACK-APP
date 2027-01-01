import { CommercialDiscovery } from './discovery-view';

export default function CommercialDiscoveryPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <CommercialDiscovery searchParams={props.searchParams} />;
}
