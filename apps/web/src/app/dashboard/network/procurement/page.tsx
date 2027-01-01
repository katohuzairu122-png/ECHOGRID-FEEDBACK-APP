import { getTranslations } from 'next-intl/server';
import { CommercialDiscovery } from '../catalogue/discover/discovery-view';

/** Materials and procurement: the existing commercial catalogue search, limited to material and procurement listing types. The sourcing-request
 * workflow itself belongs to R01D; nothing here is a placeholder control. */
const SCOPE = ['raw_material_supplied', 'finished_good_supplied', 'material_required', 'product_required', 'procurement_opportunity'] as const;

export default async function ProcurementPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const nav = await getTranslations('b2b.nav');
  return <CommercialDiscovery searchParams={props.searchParams} root="/dashboard/network/procurement" scope={SCOPE} title={nav('procurement')} />;
}
