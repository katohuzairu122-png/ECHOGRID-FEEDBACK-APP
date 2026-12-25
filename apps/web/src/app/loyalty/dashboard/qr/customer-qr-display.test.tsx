import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderWithIntl as render, screen, waitFor } from '@/test-utils';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), revoke: vi.fn() }));
vi.mock('@/lib/actions/loyalty-customer', () => ({
  refreshCustomerQrAction: mocks.refresh,
  revokeCustomerQrAction: mocks.revoke,
}));
vi.mock('react-qr-code', () => ({
  default: ({ value }: { value: string }) => <div data-testid="qr">{value}</div>,
}));

import { CustomerQrDisplay } from './customer-qr-display';

const inHours = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();

describe('CustomerQrDisplay', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the QR for a fresh 24h credential without renewing it', () => {
    render(<CustomerQrDisplay token="tok-1" expiresAt={inHours(24)} />);
    expect(screen.getByTestId('qr')).toHaveTextContent('tok-1');
    expect(screen.queryByText(/expired/i)).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('uses the server expiry label for the initial QR and formats the next expiry after rotation', async () => {
    const initial = inHours(24);
    const rotated = inHours(48);
    mocks.refresh.mockResolvedValue({ token: 'tok-rotated', expiresAt: rotated });
    const { container } = render(<CustomerQrDisplay token="tok-1" expiresAt={initial} initialExpiryLabel="Server ICU label" />);
    expect(container.querySelector('time')).toHaveTextContent('Server ICU label');
    expect(container.querySelector('time')).toHaveAttribute('dateTime', initial);
    // Automatic renewal happens when the tab returns to the foreground inside the renewal window; there is no manual control.
    // HFR-08C: no manual rotate or revoke control. GCLAP-01 adds only a view control (Enlarge QR).
    expect(screen.queryByRole('button', { name: /renew|rotate|revoke/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Enlarge QR']);
    cleanup();
    const near = render(<CustomerQrDisplay token="tok-2" expiresAt={inHours(0.2)} initialExpiryLabel="Server ICU label" />);
    await waitFor(() => expect(near.container.querySelector('time')).toHaveAttribute('dateTime', rotated));
    {
      const container = near.container;
    expect(container.querySelector('time')).not.toHaveTextContent('Server ICU label');
    expect(screen.getByTestId('qr')).toHaveTextContent('tok-rotated');
    }
  });

  it('renews immediately when the credential is already inside the renewal window', async () => {
    mocks.refresh.mockResolvedValue({ token: 'tok-new', expiresAt: inHours(24) });
    render(<CustomerQrDisplay token="tok-old" expiresAt={inHours(0.2)} />);
    await waitFor(() => expect(screen.getByTestId('qr')).toHaveTextContent('tok-new'));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('HFR-08C: offers no manual rotate or revoke control while the code is valid', () => {
    render(<CustomerQrDisplay token="tok-1" expiresAt={inHours(24)} />);
    expect(screen.queryByRole('button', { name: /renew qr|replace qr/i })).not.toBeInTheDocument();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it('reports an automatic renewal failure without losing the still-valid code', async () => {
    mocks.refresh.mockRejectedValue(new Error('offline'));
    render(<CustomerQrDisplay token="tok-1" expiresAt={inHours(0.2)} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not renew/i);
    expect(screen.getByTestId('qr')).toHaveTextContent('tok-1');
  });

  it('hides an expired credential and gives the customer a renewal path', async () => {
    mocks.refresh.mockRejectedValue(new Error('offline'));
    render(<CustomerQrDisplay token="expired-token" expiresAt={inHours(-1)} />);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your QR has expired. Renew it to continue.',
      ),
    );
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Renew QR' })).toBeEnabled();
  });
});
