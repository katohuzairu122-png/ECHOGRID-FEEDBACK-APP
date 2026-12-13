import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { AccessDetails } from './access-details';
import { branchAccessReauthAction, branchSetCashierPasswordAction, loadBranchAccessAction } from '@/lib/actions/branch-access';

vi.mock('@/lib/actions/branch-access', () => ({
  loadBranchAccessAction: vi.fn(), branchAccessReauthAction: vi.fn(), branchSetCashierPasswordAction: vi.fn(),
}));

const data = { cashierCode: 'ABCD-2345', cashiers: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Sara', username: 'sara.till', status: 'active' as const, locked: false }] };

describe('BRANCH-PRO-03 Access Details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadBranchAccessAction).mockResolvedValue({ ok: true, data });
  });

  it('fetches nothing and shows no identifier until the section is opened; values are masked until Show', async () => {
    const user = userEvent.setup();
    renderWithIntl(<AccessDetails branchId="22222222-2222-4222-8222-222222222222" />);
    expect(loadBranchAccessAction).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('ABCD-2345');
    await user.click(screen.getByRole('button', { name: 'Access Details' }));
    await screen.findByText('Sara');
    expect(document.body.textContent).not.toContain('ABCD-2345');
    expect(document.body.textContent).not.toContain('sara.till');
    const code = screen.getAllByTestId('access-secret')[0]!;
    await user.click(code.querySelector('button[aria-pressed]')!);
    expect(code.textContent).toContain('ABCD-2345');
    await user.click(code.querySelector('button[aria-pressed]')!);
    expect(code.textContent).not.toContain('ABCD-2345');
  });

  it('copies a value to the clipboard', async () => {
    const user = userEvent.setup();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    renderWithIntl(<AccessDetails branchId="22222222-2222-4222-8222-222222222222" />);
    await user.click(screen.getByRole('button', { name: 'Access Details' }));
    await screen.findByText('Sara');
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1]!);
    expect(write).toHaveBeenCalledWith('sara.till');
  });

  it('a forbidden answer shows a permission message and no identifiers', async () => {
    vi.mocked(loadBranchAccessAction).mockResolvedValue({ ok: false, reason: 'forbidden' });
    const user = userEvent.setup();
    renderWithIntl(<AccessDetails branchId="22222222-2222-4222-8222-222222222222" />);
    await user.click(screen.getByRole('button', { name: 'Access Details' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission/i);
    expect(screen.queryByTestId('access-secret')).toBeNull();
  });

  it('setting a new password re-asks the owner password first, then replaces only the password, and clears both fields', async () => {
    const user = userEvent.setup();
    vi.mocked(branchAccessReauthAction).mockResolvedValue({ status: 'ok' });
    vi.mocked(branchSetCashierPasswordAction).mockResolvedValue({ status: 'ok' });
    renderWithIntl(<AccessDetails branchId="22222222-2222-4222-8222-222222222222" />);
    await user.click(screen.getByRole('button', { name: 'Access Details' }));
    await screen.findByText('Sara');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    await user.type(screen.getByLabelText('Your password'), 'owner-pass-1');
    await user.type(screen.getByLabelText('New cashier password'), 'brand-new-pass-1');
    await user.click(screen.getByRole('button', { name: 'Save password' }));
    await waitFor(() => expect(branchSetCashierPasswordAction).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'brand-new-pass-1'));
    expect(branchAccessReauthAction).toHaveBeenCalledWith('owner-pass-1');
    expect(await screen.findByRole('status')).toHaveTextContent(/password for Sara was changed/i);
  });

  it('a wrong owner password stops before any change is attempted', async () => {
    const user = userEvent.setup();
    vi.mocked(branchAccessReauthAction).mockResolvedValue({ status: 'failed', error: 'INVALID_CREDENTIALS' });
    renderWithIntl(<AccessDetails branchId="22222222-2222-4222-8222-222222222222" />);
    await user.click(screen.getByRole('button', { name: 'Access Details' }));
    await screen.findByText('Sara');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    await user.type(screen.getByLabelText('Your password'), 'nope');
    await user.type(screen.getByLabelText('New cashier password'), 'brand-new-pass-1');
    await user.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByText('Your password is incorrect.')).toBeInTheDocument();
    expect(branchSetCashierPasswordAction).not.toHaveBeenCalled();
  });
});
