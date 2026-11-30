import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { joinLoyaltyAction } from '@/lib/actions/loyalty-customer';
import { navigateWithCommittedCookies } from '@/lib/browser-navigation';
import { CheckinPanel } from './checkin-panel';

vi.mock('@/lib/actions/loyalty-customer', () => ({ joinLoyaltyAction: vi.fn() }));
vi.mock('@/lib/browser-navigation', () => ({ navigateWithCommittedCookies: vi.fn() }));

const props = { token: 'qr-token', branchName: 'Main branch', businessName: 'Demo Cafe' };

describe('loyalty-first enrollment', () => {
  beforeEach(() => vi.clearAllMocks());
  it('offers authentication without an automatic check-in', () => {
    render(<CheckinPanel {...props} signedIn={false} canJoin={false} />);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/loyalty/login?next=%2Floyalty%2Fqr-token');
    expect(screen.queryByText('Thank you!')).not.toBeInTheDocument();
    expect(joinLoyaltyAction).not.toHaveBeenCalled();
  });
  it('requires explicit consent and opens the unified QR after membership succeeds', async () => {
    const user = userEvent.setup();
    vi.mocked(joinLoyaltyAction).mockResolvedValue({} as Awaited<ReturnType<typeof joinLoyaltyAction>>);
    render(<CheckinPanel {...props} signedIn canJoin />);
    const button = screen.getByRole('button', { name: 'Join loyalty' });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(button);
    expect(joinLoyaltyAction).toHaveBeenCalledWith('qr-token', true);
    await vi.waitFor(() => expect(navigateWithCommittedCookies).toHaveBeenCalledWith('/loyalty/dashboard/qr'));
  });
  it('does not offer enrollment without server eligibility', () => {
    render(<CheckinPanel {...props} signedIn canJoin={false} />);
    expect(screen.queryByRole('button', { name: 'Join loyalty' })).not.toBeInTheDocument();
    expect(joinLoyaltyAction).not.toHaveBeenCalled();
  });
});
