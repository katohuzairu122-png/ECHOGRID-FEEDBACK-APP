export const kinds = [
  'product_sold', 'service_offered', 'raw_material_supplied', 'finished_good_supplied',
  'material_required', 'product_required', 'procurement_opportunity', 'wholesale_service', 'distribution_service',
] as const;
export const classes = ['supplier', 'buyer', 'manufacturer', 'distributor', 'service_provider'] as const;
export const availability = ['available', 'limited', 'on_request', 'unavailable'] as const;
export type Listing = {
  id: string;
  version: number;
  kind: (typeof kinds)[number];
  name: string;
  description: string;
  unit: string | null;
  coverage: string | null;
  availability: (typeof availability)[number];
  imageAssetId: string | null;
  status: 'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn' | 'archived';
};
