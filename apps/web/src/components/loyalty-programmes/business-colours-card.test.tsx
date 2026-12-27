import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { BusinessColoursCard } from './business-colours-card';

vi.mock('@/lib/actions/business-colours', () => ({ saveBusinessColoursAction: vi.fn() }));

const set = { primaryColor: '#1f3a5f', secondaryColor: '#ffffff', accentColor: '#f5c542' };

it('shows the saved colours with a live preview and a save control for an editor', () => {
  renderWithIntl(<BusinessColoursCard initial={set} canEdit />);
  expect(screen.getByLabelText('Primary colour')).toHaveValue('#1f3a5f');
  expect(screen.getByTestId('business-colours-preview')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save business colours' })).toBeEnabled();
});
it('blocks saving and explains when the text is not readable on the primary colour', async () => {
  renderWithIntl(<BusinessColoursCard initial={set} canEdit />);
  const text = screen.getByLabelText('Secondary (text) colour') as HTMLInputElement;
  await userEvent.setup().click(text);
  const { fireEvent } = await import('@testing-library/react');
  fireEvent.change(text, { target: { value: '#1f3a60' } });
  expect(screen.getByTestId('business-colours-contrast')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save business colours' })).toBeDisabled();
});
it('is read-only without the settings permission', () => {
  renderWithIntl(<BusinessColoursCard initial={set} canEdit={false} />);
  expect(screen.getByLabelText('Primary colour')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save business colours' })).toBeNull();
});
