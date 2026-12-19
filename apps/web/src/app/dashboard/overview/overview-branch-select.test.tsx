import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OverviewBranchSelect } from './overview-branch-select';

const branches = [
  { value: 'b-1', label: 'Kampala Central' },
  { value: 'b-2', label: 'Entebbe Road' },
];

function hidden(container: HTMLElement): HTMLInputElement {
  return container.querySelector('input[type="hidden"][name="branch"]') as HTMLInputElement;
}

describe('OverviewBranchSelect', () => {
  it('submits an empty branch (all branches) until one is chosen', () => {
    const { container } = render(
      <OverviewBranchSelect label="Branch" allLabel="All branches" emptyLabel="No match" branches={branches} initial="" />,
    );
    expect(hidden(container).value).toBe('');
  });

  it('filters by typing and carries the chosen branch id in the form field', async () => {
    const { container } = render(
      <OverviewBranchSelect label="Branch" allLabel="All branches" emptyLabel="No match" branches={branches} initial="" />,
    );
    const box = screen.getByRole('combobox', { name: 'Branch' });
    await userEvent.click(box);
    await userEvent.type(box, 'ebb');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Entebbe Road']);
    await userEvent.keyboard('{Enter}');
    expect(hidden(container).value).toBe('b-2');
  });

  it('can return to all branches and starts from the active branch', async () => {
    const { container } = render(
      <OverviewBranchSelect label="Branch" allLabel="All branches" emptyLabel="No match" branches={branches} initial="b-1" />,
    );
    expect(hidden(container).value).toBe('b-1');
    const box = screen.getByRole('combobox', { name: 'Branch' });
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('option', { name: 'All branches' }));
    expect(hidden(container).value).toBe('');
  });
});
