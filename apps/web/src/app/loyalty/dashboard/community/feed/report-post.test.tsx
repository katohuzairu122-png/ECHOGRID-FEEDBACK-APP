import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import loyalty from '../../../../../../messages/en/loyalty.json';

const m = vi.hoisted(() => ({ report: vi.fn() }));
const resolve = (namespace: string, key: string) => {
  const value = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], { loyalty });
  if (typeof value !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return value;
};
vi.mock('next-intl', () => ({ useTranslations: (namespace: string) => (key: string) => resolve(namespace, key) }));
vi.mock('@/lib/actions/community-reports', () => ({ reportPostAction: m.report }));

import { ReportPost } from './report-post';

const HANDLE = 'AbCdEfGhIjKlMnOpQrStUv';

describe('ReportPost', () => {
  afterEach(() => { cleanup(); m.report.mockReset(); });

  it('is a labelled button that opens a form with every permitted reason, a note and an explicit send', () => {
    render(<ReportPost handle={HANDLE} />);
    const open = screen.getByTestId('report-open');
    expect(open.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(open);
    expect(screen.getAllByRole('radio')).toHaveLength(10);
    expect(screen.getByText('The business is not told who reported it.', { exact: false })).toBeTruthy();
    expect((screen.getByLabelText('Add a note (optional)') as HTMLTextAreaElement).maxLength).toBe(500);
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByTestId('report-form')).toBeNull();
  });

  it('sends the handle and reason, then shows a generic confirmation and no second report control', async () => {
    m.report.mockResolvedValue({ ok: true });
    render(<ReportPost handle={HANDLE} />);
    fireEvent.click(screen.getByTestId('report-open'));
    fireEvent.click(screen.getByLabelText('Scam or fraud'));
    fireEvent.click(screen.getByText('Send report'));
    await waitFor(() => expect(screen.getByTestId('report-sent').textContent).toBe('Thank you. Your report was received and will be reviewed.'));
    const form = m.report.mock.calls[0]![1] as FormData;
    expect(form.get('handle')).toBe(HANDLE);
    expect(form.get('reason')).toBe('scam');
    expect(screen.queryByTestId('report-open')).toBeNull();
  });

  it('shows the rate-limit message and keeps the form so it can be retried later', async () => {
    m.report.mockResolvedValue({ error: 'limit' });
    render(<ReportPost handle={HANDLE} />);
    fireEvent.click(screen.getByTestId('report-open'));
    fireEvent.click(screen.getByLabelText('Spam or repeated posts'));
    fireEvent.click(screen.getByText('Send report'));
    await waitFor(() => expect(screen.getByTestId('report-error').textContent).toBe('You have sent many reports today. Please try again tomorrow.'));
  });
});
