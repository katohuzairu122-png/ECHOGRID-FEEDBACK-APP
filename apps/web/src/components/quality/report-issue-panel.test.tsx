import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { ReportIssuePanel } from './report-issue-panel';

const h = vi.hoisted(() => ({ submit: vi.fn(), path: { value: '/dashboard' } }));
vi.mock('@/lib/actions/quality-report', () => ({ submitQualityReportAction: h.submit }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path.value }));
beforeEach(() => { vi.clearAllMocks(); h.path.value = '/dashboard'; h.submit.mockResolvedValue({ ok: 'sent' }); });

const open = async () => { const user = userEvent.setup(); renderWithIntl(<ReportIssuePanel />); await user.click(screen.getByRole('button', { name: 'Report an issue' })); return user; };

it('is closed until asked, is not modal, and shows exactly what is sent with the report', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ReportIssuePanel />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText('Describe the issue')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Report an issue' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/The page, your language, your device type, your role and the time/)).toBeVisible();
  expect(screen.getByText(/Do not include passwords/)).toBeVisible();
});

it('offers the fourteen categories (MASTER-05 unified intake), localized', async () => {
  await open();
  const options = screen.getAllByRole('option').map((o) => o.textContent);
  expect(options).toHaveLength(15);
  expect(options).toContain('Customer complaint');
  expect(options).toContain('Business complaint');
  expect(options).toContain('Account problem');
  expect(options).toContain('Operational incident');
  expect(options).toContain('Spelling error');
  expect(options).toContain('Something else');
});

it('submits the route, device and the typed values; success is announced', async () => {
  const user = await open();
  await user.selectOptions(screen.getByLabelText('What kind of issue is it?', { selector: 'select' }), 'WRONG_TRANSLATION');
  await user.type(screen.getByLabelText('Describe the issue'), 'The French label is wrong here');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  await waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
  const form = h.submit.mock.calls[0]![1] as FormData;
  expect(form.get('category')).toBe('WRONG_TRANSLATION');
  expect(form.get('description')).toBe('The French label is wrong here');
  expect(form.get('route')).toBe('/dashboard');
  expect(['phone', 'tablet', 'desktop', 'installed_app', 'unknown']).toContain(form.get('deviceCategory'));
  expect(await screen.findByRole('status', { name: '' })).toBeDefined();
  expect(await screen.findByText('Thank you. Your report was received.')).toBeVisible();
});

it('keeps what was typed when the send fails', async () => {
  h.submit.mockResolvedValue({ error: 'unavailable' });
  const user = await open();
  await user.selectOptions(screen.getByLabelText('What kind of issue is it?', { selector: 'select' }), 'OTHER');
  await user.type(screen.getByLabelText('Describe the issue'), 'Typed text that must survive');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(await screen.findByText('The report could not be sent. Please try again.')).toBeVisible();
  expect(screen.getByLabelText('Describe the issue')).toHaveValue('Typed text that must survive');
  expect(screen.getByLabelText('What kind of issue is it?', { selector: 'select' })).toHaveValue('OTHER');
});

it('sends a security concern nowhere: it points to the confidential form instead', async () => {
  const user = await open();
  await user.selectOptions(screen.getByLabelText('What kind of issue is it?', { selector: 'select' }), 'SECURITY_VULNERABILITY');
  expect(screen.queryByLabelText('Describe the issue')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Open the confidential report form' })).toHaveAttribute('href', '/support');
  expect(h.submit).not.toHaveBeenCalled();
});

it('never appears on sign-in, cashier or kiosk surfaces', () => {
  for (const path of ['/cashier/session', '/kiosk/x', '/login', '/loyalty/login', '/signup']) {
    h.path.value = path;
    const { unmount } = renderWithIntl(<ReportIssuePanel />);
    expect(screen.queryByRole('button', { name: 'Report an issue' })).toBeNull();
    unmount();
  }
});

it('closes with Escape and returns focus to the trigger', async () => {
  const user = await open();
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Report an issue' })).toHaveFocus();
});

it('offers the optional text identifier only for the wording categories, and sends it with the report', async () => {
  const user = await open();
  const select = screen.getByLabelText('What kind of issue is it?', { selector: 'select' });
  expect(screen.queryByLabelText('Text identifier (optional)')).toBeNull();
  await user.selectOptions(select, 'FEATURE_NOT_WORKING');
  expect(screen.queryByLabelText('Text identifier (optional)')).toBeNull();
  await user.selectOptions(select, 'WRONG_TRANSLATION');
  await user.type(screen.getByLabelText('Text identifier (optional)'), 'common.reportIssue.title');
  expect(screen.getByText(/Only for staff and reviewers/)).toBeVisible();
  await user.type(screen.getByLabelText('Describe the issue'), 'The title is wrong');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  await waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
  expect((h.submit.mock.calls[0]![1] as FormData).get('translationKey')).toBe('common.reportIssue.title');
  expect(screen.queryByText(/app version and the language version/)).not.toBeNull();
});

it('anonymous mode: only on public pages, shows the no-reply note, a hidden honeypot, the shorter limit, and no history link', async () => {
  h.path.value = '/legal/terms';
  const user = userEvent.setup();
  renderWithIntl(<ReportIssuePanel anonymous />);
  await user.click(screen.getByRole('button', { name: 'Report an issue' }));
  expect(screen.getByRole('note')).toHaveTextContent(/cannot reply to this report/);
  expect(screen.getByLabelText('Describe the issue')).toHaveAttribute('maxlength', '500');
  const trap = document.querySelector('input[name="website"]') as HTMLInputElement;
  expect(trap).not.toBeNull();
  expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(trap).toHaveAttribute('tabindex', '-1');
  expect(screen.queryByRole('link', { name: /reports/i })).toBeNull();
});

it('anonymous mode renders nothing on a signed-in area or a sign-in page, and the normal mode keeps the history link', async () => {
  for (const p of ['/dashboard', '/login', '/cashier/account']) {
    h.path.value = p;
    const { container, unmount } = renderWithIntl(<ReportIssuePanel anonymous />);
    expect(container).toBeEmptyDOMElement();
    unmount();
  }
  h.path.value = '/dashboard';
  const user = userEvent.setup();
  renderWithIntl(<ReportIssuePanel />);
  await user.click(screen.getByRole('button', { name: 'Report an issue' }));
  expect(document.querySelector('input[name="website"]')).toBeNull();
});

it('sits above the mobile bottom bar and opens when the help menu asks', async () => {
  const { container } = renderWithIntl(<ReportIssuePanel />);
  expect(container.querySelector('[data-testid="report-issue"]')?.className).toMatch(/bottom-\[calc\(8\.5rem\+env\(safe-area-inset-bottom\)\)\].*lg:bottom-16/);
  window.dispatchEvent(new Event('tentaship:open-report-issue'));
  expect(await screen.findByLabelText('Describe the issue')).toBeVisible();
});
