import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { ReportHistory } from './report-history';

const h = vi.hoisted(() => ({ reopen: vi.fn() }));
vi.mock('@/lib/actions/quality-workspace', () => ({ reopenOwnQualityReportAction: h.reopen }));
beforeEach(() => { vi.clearAllMocks(); h.reopen.mockResolvedValue({ ok: 'reopened' }); });

const base = { createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z' };
const reports = [
  { id: '11111111-1111-4111-8111-111111111111', category: 'WRONG_TRANSLATION', status: 'RESOLVED', publicMessage: 'Thanks, this is fixed.', canReopen: true, ...base },
  { id: '22222222-2222-4222-8222-222222222222', category: 'OTHER', status: 'SUBMITTED', publicMessage: null, canReopen: false, ...base },
];

it('shows category, status and the public team message, and offers reopening only where allowed', () => {
  renderWithIntl(<ReportHistory reports={reports} plane="customer" />);
  expect(screen.getAllByTestId('own-report')).toHaveLength(2);
  expect(screen.getByText('Wrong translation')).toBeVisible();
  expect(screen.getByText('Resolved')).toBeVisible();
  expect(screen.getByText(/Thanks, this is fixed\./)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Reopen' })).toHaveLength(1);
});

it('says so when there are no reports', () => {
  renderWithIntl(<ReportHistory reports={[]} plane="staff" />);
  expect(screen.getByRole('status')).toHaveTextContent('You have not sent any reports.');
});

it('reopens with a note for the chosen plane', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ReportHistory reports={reports} plane="customer" />);
  await user.click(screen.getByRole('button', { name: 'Reopen' }));
  await user.type(screen.getByLabelText('Why are you reopening it?'), 'Still wrong on my phone');
  await user.click(screen.getByRole('button', { name: 'Reopen report' }));
  await waitFor(() => expect(h.reopen).toHaveBeenCalledTimes(1));
  expect(h.reopen.mock.calls[0]![0]).toBe('customer');
  const form = h.reopen.mock.calls[0]![2] as FormData;
  expect(form.get('id')).toBe(reports[0]!.id);
  expect(form.get('note')).toBe('Still wrong on my phone');
  expect(await screen.findByText('The report was reopened.')).toBeVisible();
});

it('keeps the typed note when the reopen fails', async () => {
  h.reopen.mockResolvedValue({ error: 'unavailable' });
  const user = userEvent.setup();
  renderWithIntl(<ReportHistory reports={reports} plane="staff" />);
  await user.click(screen.getByRole('button', { name: 'Reopen' }));
  await user.type(screen.getByLabelText('Why are you reopening it?'), 'Typed reason that must stay');
  await user.click(screen.getByRole('button', { name: 'Reopen report' }));
  expect(await screen.findByText('The report could not be reopened.')).toBeVisible();
  expect(screen.getByLabelText('Why are you reopening it?')).toHaveValue('Typed reason that must stay');
});
