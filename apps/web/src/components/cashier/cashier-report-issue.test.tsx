import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { CashierReportIssue } from './cashier-report-issue';

const h = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock('@/lib/cashier/quality-report-action', () => ({ cashierSubmitQualityReportAction: h.submit }));
beforeEach(() => { vi.clearAllMocks(); h.submit.mockResolvedValue({ ok: 'sent' }); });

it('is an inline card (no dialog, no floating trigger) and never offers the confidential category', () => {
  renderWithIntl(<CashierReportIssue />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Report an issue' })).toBeVisible();
  const options = screen.getAllByRole('option').map((o) => o.textContent);
  expect(options).toHaveLength(10);
  expect(options.join('|')).not.toMatch(/security/i);
});

it('submits the typed values and announces success; the submit button needs a category', async () => {
  const user = userEvent.setup();
  renderWithIntl(<CashierReportIssue />);
  expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
  await user.selectOptions(screen.getByLabelText('What kind of issue is it?', { selector: 'select' }), 'WRONG_TRANSLATION');
  await user.type(screen.getByLabelText('Describe the issue'), 'The French label is wrong.');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  await waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
  const form = h.submit.mock.calls[0]![1] as FormData;
  expect(form.get('category')).toBe('WRONG_TRANSLATION');
  expect(form.has('route')).toBe(false);
  expect(await screen.findByRole('status')).toHaveTextContent(/Thank you/i);
});
