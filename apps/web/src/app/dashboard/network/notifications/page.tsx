import { NetworkWorkspace, type NetworkView } from '../network-workspace';

const view: NetworkView = 'notifications';

export default function Page({ searchParams }: { searchParams: Parameters<typeof NetworkWorkspace>[0]['searchParams'] & object }) {
  return <NetworkWorkspace view={view} searchParams={searchParams} />;
}
