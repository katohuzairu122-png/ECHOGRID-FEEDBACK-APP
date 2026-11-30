import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { enrollFromQrAction } from '@/lib/actions/loyalty-customer';
import { navigateWithCommittedCookies } from '@/lib/browser-navigation';
import { CheckinPanel } from './checkin-panel';

vi.mock('@/lib/actions/loyalty-customer', () => ({ enrollFromQrAction: vi.fn() }));
vi.mock('@/lib/browser-navigation', () => ({ navigateWithCommittedCookies: vi.fn() }));

const props = { token: 'qr-token', branchName: 'Main branch', businessName: 'Demo Cafe' };

describe('loyalty-first enrollment', () => {
  beforeEach(() => vi.clearAllMocks());
  it('offers authentication without an automatic check-in', () => {
    render(<CheckinPanel {...props} signedIn={false} canJoin={false} />);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/loyalty/login?next=%2Floyalty%2Fqr-token');
    expect(screen.queryByText('Thank you!')).not.toBeInTheDocument();
    expect(enrollFromQrAction).not.toHaveBeenCalled();
  });
  it('requires explicit consent and opens the unified QR after membership succeeds', async () => {
    const user = userEvent.setup();
    vi.mocked(enrollFromQrAction).mockResolvedValue({ joined: true });
    render(<CheckinPanel {...props} signedIn canJoin />);
    const button = screen.getByRole('button', { name: 'Join loyalty' });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(button);
    expect(enrollFromQrAction).toHaveBeenCalledWith('qr-token', true);
    await vi.waitFor(() => expect(navigateWithCommittedCookies).toHaveBeenCalledWith('/loyalty/dashboard/qr'));
  });
  it('offers phone verification only for the explicit phone-required result', async () => {
    const user = userEvent.setup();
    vi.mocked(enrollFromQrAction).mockResolvedValueOnce({ joined: false, phoneRequired: true });
    render(<CheckinPanel {...props} signedIn canJoin />);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Join loyalty' }));
    expect(await screen.findByRole('link', { name: 'Verify my phone' })).toHaveAttribute('href', '/loyalty/dashboard/phone?next=%2Floyalty%2Fqr-token');
    expect(navigateWithCommittedCookies).not.toHaveBeenCalled();
  });
  it('does not offer enrollment without server eligibility', () => {
    render(<CheckinPanel {...props} signedIn canJoin={false} />);
    expect(screen.queryByRole('button', { name: 'Join loyalty' })).not.toBeInTheDocument();
    expect(enrollFromQrAction).not.toHaveBeenCalled();
  });
});
