import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { TransitionForm } from './transition-form';

const h = vi.hoisted(() => ({ move: vi.fn() }));
vi.mock('@/lib/actions/quality-workspace', () => ({ transitionQualityReportAction: h.move }));
beforeEach(() => { vi.clearAllMocks(); h.move.mockResolvedValue({ ok: 'saved' }); });
const ID = '33333333-3333-4333-8333-333333333333';

it('offers only the legal next statuses and nothing when there are none', () => {
  const { container, rerender } = renderWithIntl(<TransitionForm id={ID} options={['TRIAGED', 'DUPLICATE', 'REJECTED']} />);
  const names = screen.getAllByRole('option').map((o) => o.textContent);
  expect(names).toEqual(['New status', 'Sorted', 'Duplicate', 'Not accepted']);
  rerender(<TransitionForm id={ID} options={[]} />);
  expect(container.querySelector('form')).toBeNull();
});

it('keeps the internal note and the reporter message in separate fields and submits both', async () => {
  const user = userEvent.setup();
  renderWithIntl(<TransitionForm id={ID} options={['RESOLVED']} />);
  await user.selectOptions(screen.getByLabelText('New status'), 'RESOLVED');
  await user.type(screen.getByLabelText('Internal note (never shown to the reporter)'), 'catalogue fixed');
  await user.type(screen.getByLabelText('Message to the reporter (optional)'), 'This is corrected.');
  await user.click(screen.getByRole('button', { name: 'Save change' }));
  await waitFor(() => expect(h.move).toHaveBeenCalledTimes(1));
  const form = h.move.mock.calls[0]![1] as FormData;
  expect(form.get('id')).toBe(ID);
  expect(form.get('to')).toBe('RESOLVED');
  expect(form.get('note')).toBe('catalogue fixed');
  expect(form.get('publicMessage')).toBe('This is corrected.');
  expect(await screen.findByText('Status updated.')).toBeVisible();
});

it('asks for the original report when marking a duplicate, and keeps the input after a refusal', async () => {
  h.move.mockResolvedValue({ error: 'verifier' });
  const user = userEvent.setup();
  renderWithIntl(<TransitionForm id={ID} options={['DUPLICATE']} />);
  await user.selectOptions(screen.getByLabelText('New status'), 'DUPLICATE');
  await user.type(screen.getByLabelText('ID of the original report'), '44444444-4444-4444-8444-444444444444');
  await user.click(screen.getByRole('button', { name: 'Save change' }));
  expect(await screen.findByText('Someone other than the person who resolved it must verify it.')).toBeVisible();
  expect(screen.getByLabelText('ID of the original report')).toHaveValue('44444444-4444-4444-8444-444444444444');
});
