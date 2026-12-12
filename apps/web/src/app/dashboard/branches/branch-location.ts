import type { BranchDto } from '@echo-grid-feedback/shared-types';

export function branchLocation(branch: BranchDto) {
  return [branch.addressLine1, branch.addressLine2, branch.city, branch.stateProvince, branch.postalCode, branch.countryCode].filter(Boolean).join(', ');
}
