import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderWithIntl as render, screen, waitFor } from '@/test-utils';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({ load: vi.fn(), refresh: vi.fn(), revoke: vi.fn() }));
vi.mock('@/lib/actions/loyalty-customer', () => ({
  loadCardQrAction: mocks.load,
  refreshCustomerQrAction: mocks.refresh,
  revokeCustomerQrAction: mocks.revoke,
}));
vi.mock('react-qr-code', () => ({ default: ({ value }: { value: string }) => <div data-testid="qr">{value}</div> }));

import { CardQrAction } from './card-qr-action';

const inHours = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();

describe('CardQrAction', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows only the action until opened: no credential is fetched or rendered on load', () => {
    render(<CardQrAction />);
    expect(screen.getByTestId('card-show-qr')).toBeInTheDocument();
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it('valid: opens a dialog with the identity QR and the "scan is not proof" note', async () => {
    mocks.load.mockResolvedValue({ status: 'ok', token: 'tok-card', expiresAt: inHours(24) });
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    expect(await screen.findByTestId('qr')).toHaveTextContent('tok-card');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('card-qr-note')).toHaveTextContent(/not proof of purchase/i);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('expired credential: the existing display renews it instead of showing a stale code', async () => {
    mocks.load.mockResolvedValue({ status: 'ok', token: 'tok-old', expiresAt: inHours(-1) });
    mocks.refresh.mockResolvedValue({ token: 'tok-renewed', expiresAt: inHours(24) });
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    await waitFor(() => expect(screen.getByTestId('qr')).toHaveTextContent('tok-renewed'));
    expect(screen.queryByText('tok-old')).not.toBeInTheDocument();
  });

  it('unavailable: shows an error with retry, and retry can recover', async () => {
    mocks.load.mockResolvedValueOnce({ status: 'unavailable' }).mockResolvedValueOnce({ status: 'ok', token: 'tok-2', expiresAt: inHours(24) });
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    expect(await screen.findByTestId('card-qr-error')).toHaveTextContent(/unavailable/i);
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByTestId('qr')).toHaveTextContent('tok-2');
  });

  it('a rejected server action also resolves to the unavailable state', async () => {
    mocks.load.mockRejectedValue(new Error('boom'));
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    expect(await screen.findByTestId('card-qr-error')).toBeInTheDocument();
  });

  it('unauthorized: asks to sign in again, no QR, no retry loop', async () => {
    mocks.load.mockResolvedValue({ status: 'unauthorized' });
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    expect(await screen.findByTestId('card-qr-error')).toHaveTextContent(/sign in again/i);
    expect(screen.queryByTestId('qr')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  it('closing drops the credential from the UI', async () => {
    mocks.load.mockResolvedValue({ status: 'ok', token: 'tok-close', expiresAt: inHours(24) });
    render(<CardQrAction />);
    await userEvent.click(screen.getByTestId('card-show-qr'));
    await screen.findByTestId('qr');
    await userEvent.click(screen.getAllByRole('button', { name: /^close$/i })[0]!);
    await waitFor(() => expect(screen.queryByTestId('qr')).not.toBeInTheDocument());
  });
});
