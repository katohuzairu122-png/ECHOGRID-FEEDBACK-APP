import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { DataTable } from './data-table';
import { CompactList } from './compact-list';
import { ConfirmDialog } from './confirm-dialog';
import { DetailDrawer } from './detail-drawer';
import { SearchableSelect } from './searchable-select';

type Row = { id: string; name: string; points: number };
const rows: Row[] = [
  { id: 'a', name: 'Amina', points: 12 },
  { id: 'b', name: 'Brian', points: 3 },
];
const columns = [
  { key: 'name', header: 'Name', cell: (r: Row) => r.name, primary: true },
  { key: 'points', header: 'Points', cell: (r: Row) => r.points, numeric: true },
];

describe('DataTable', () => {
  it('renders one real table plus a stacked card list with the same rows', () => {
    render(
      <DataTable
        caption="Customers"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        empty="None"
      />,
    );
    expect(screen.getByRole('table', { hidden: true })).toBeTruthy();
    expect(screen.getAllByText('Amina')).toHaveLength(2);
    expect(screen.getAllByRole('columnheader', { hidden: true }).map((h) => h.textContent)).toEqual(
      ['Name', 'Points'],
    );
  });
  it('shows the empty state, never zero rows as a table', () => {
    render(
      <DataTable
        caption="Customers"
        columns={columns}
        rows={[]}
        rowKey={(r: Row) => r.id}
        empty="No customers yet"
      />,
    );
    expect(screen.getByTestId('data-table-empty').textContent).toBe('No customers yet');
    expect(screen.queryByRole('table', { hidden: true })).toBeNull();
  });
});

describe('CompactList', () => {
  it('lists rows with meta and trailing value, and an empty state', () => {
    const { rerender } = render(
      <CompactList
        label="Recent"
        items={[{ id: '1', title: 'Coffee', meta: 'Main branch', trailing: '+5' }]}
        empty="Nothing"
      />,
    );
    const list = screen.getByRole('list', { name: 'Recent' });
    expect(within(list).getByText('Main branch')).toBeTruthy();
    expect(within(list).getByText('+5')).toBeTruthy();
    rerender(<CompactList label="Recent" items={[]} empty="Nothing" />);
    expect(screen.getByTestId('compact-list-empty').textContent).toBe('Nothing');
  });
});

describe('ConfirmDialog', () => {
  it('confirms or cancels through two labelled buttons', async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Remove staff?"
        description="This cannot be undone."
        confirmLabel="Remove"
        cancelLabel="Keep"
        onConfirm={onConfirm}
        destructive
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Remove staff?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it('disables confirm while pending', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="T"
        description="D"
        confirmLabel="Go"
        cancelLabel="No"
        onConfirm={() => undefined}
        pending
      />,
    );
    expect((screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('DetailDrawer', () => {
  it('opens a titled dialog with a labelled close control', async () => {
    const onOpenChange = vi.fn();
    render(
      <DetailDrawer open onOpenChange={onOpenChange} title="Amina" closeLabel="Close details">
        <p>Detail body</p>
      </DetailDrawer>,
    );
    expect(screen.getByRole('dialog', { name: 'Amina' })).toBeTruthy();
    expect(screen.getByText('Detail body')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false);
  });
});

describe('SearchableSelect', () => {
  const options = [
    { value: 'kla', label: 'Kampala' },
    { value: 'ent', label: 'Entebbe' },
    { value: 'jin', label: 'Jinja' },
  ];
  function Harness() {
    const [v, setV] = useState<string | null>(null);
    return (
      <>
        <SearchableSelect
          label="Branch"
          options={options}
          value={v}
          onChange={setV}
          placeholder="Choose"
          emptyLabel="No match"
        />
        <output>{v}</output>
      </>
    );
  }
  it('filters by typing and selects with the keyboard', async () => {
    render(<Harness />);
    const box = screen.getByRole('combobox', { name: 'Branch' });
    await userEvent.click(box);
    await userEvent.type(box, 'en');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Entebbe']);
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('status').textContent).toBe('ent');
  });
  it('reports an empty result', async () => {
    render(<Harness />);
    const box = screen.getByRole('combobox', { name: 'Branch' });
    await userEvent.type(box, 'zzz');
    expect(screen.getByText('No match')).toBeTruthy();
  });
});
