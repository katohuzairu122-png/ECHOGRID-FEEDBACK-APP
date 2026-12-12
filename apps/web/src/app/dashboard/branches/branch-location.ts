import type { BranchDto } from '@echo-grid-feedback/shared-types';

export function branchLocation(branch: BranchDto) {
  return [branch.addressLine1, branch.addressLine2, branch.city, branch.stateProvince, branch.postalCode, branch.countryCode].filter(Boolean).join(', ');
}

export function branchStatusClass(status: BranchDto['status']) {
  return `whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${status === 'active' ? 'border-brand-400 text-brand-800' : 'border-neutral-300 text-neutral-700'}`;
}
