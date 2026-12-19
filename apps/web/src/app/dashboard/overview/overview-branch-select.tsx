'use client';

import * as React from 'react';
import { SearchableSelect, type SelectOption } from '@/components/ds/searchable-select';

/**
 * GLOBAL-UX-02-OD-03: the overview's branch filter as a searchable selector (a business can have many branches). It stays a plain GET form:
 * the chosen branch id travels in a hidden `branch` field, an empty value means all branches, and the server still validates the id.
 */
export function OverviewBranchSelect({
  label,
  allLabel,
  emptyLabel,
  branches,
  initial,
}: {
  label: string;
  allLabel: string;
  emptyLabel: string;
  branches: SelectOption[];
  initial: string;
}) {
  const [value, setValue] = React.useState(initial);
  const options = React.useMemo(() => [{ value: '', label: allLabel }, ...branches], [allLabel, branches]);
  return (
    <>
      <input type="hidden" name="branch" value={value} />
      <SearchableSelect label={label} options={options} value={value} onChange={setValue} placeholder={allLabel} emptyLabel={emptyLabel} />
    </>
  );
}
