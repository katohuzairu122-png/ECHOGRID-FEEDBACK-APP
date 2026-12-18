import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { HandlingForm } from './handling-form';

const h = vi.hoisted(() => ({ act: vi.fn() }));
vi.mock('@/lib/actions/quality-workspace', () => ({ handleQualityReportAction: h.act }));
beforeEach(() => { vi.clearAllMocks(); h.act.mockResolvedValue({ ok: 'saved' }); });
const ID = '33333333-3333-4333-8333-333333333333';
const base = { priority: 'NORMAL', assigneeUserId: null, escalatedAt: null, retentionClass: 'STANDARD', legalHold: false, history: [] };

it('shows current handling, sends the chosen values and reports success', async () => {
  const user = userEvent.setup();
  renderWithIntl(<HandlingForm id={ID} handling={base} />);
  expect(screen.getByLabelText('Priority')).toHaveValue('NORMAL');
  await user.selectOptions(screen.getByLabelText('Priority'), 'URGENT');
  await user.click(screen.getByLabelText('Legal hold (prevents automatic deletion)'));
  await user.type(screen.getByLabelText('Reason (required for escalation, legal hold and evidence)'), 'Synthetic reason text.');
  await user.click(screen.getByRole('button', { name: 'Save handling' }));
  await waitFor(() => expect(h.act).toHaveBeenCalledTimes(1));
  const form = h.act.mock.calls[0]![1] as FormData;
  expect(form.get('id')).toBe(ID);
  expect(form.get('priority')).toBe('URGENT');
  expect(form.get('priorityCurrent')).toBe('NORMAL');
  expect(form.get('legalHold')).toBe('on');
  expect(form.get('reason')).toBe('Synthetic reason text.');
  expect(await screen.findByText('Status updated.')).toBeVisible();
});

it('locks an existing escalation and explains refusals', async () => {
  h.act.mockResolvedValue({ error: 'assignee' });
  const user = userEvent.setup();
  renderWithIntl(<HandlingForm id={ID} handling={{ ...base, escalatedAt: '2026-12-18T10:00:00.000Z' }} />);
  expect(screen.getByLabelText(/Escalate \(cannot be withdrawn\)/)).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Save handling' }));
  expect(await screen.findByText('The assignee must be an active support or admin user.')).toBeVisible();
});
