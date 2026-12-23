import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import loyalty from '../../../messages/en/loyalty.json';

const tickets = vi.fn();
const redeem = vi.fn();
vi.mock('@/lib/actions/unified-qr', () => ({ counterTicketsAction: (...a: unknown[]) => tickets(...a), counterRedeemAction: (...a: unknown[]) => redeem(...a) }));
import { CounterTicketsPanel } from './counter-tickets-panel';

const ui = (over: Partial<{ purchaseCompleted: boolean }> = {}) => render(
  <NextIntlClientProvider locale="en" messages={{ loyalty }}>
    <CounterTicketsPanel lookupToken="tok" businessId="b" branchId="br" purchaseKey="key-1" purchaseCompleted={over.purchaseCompleted ?? true} />
  </NextIntlClientProvider>,
);
const one = { id: 't1', rewardMinor: 1000, currency: 'KWD', minRedeemMinor: 2000 };

describe('CounterTicketsPanel', () => {
  it('renders nothing and calls nothing before the purchase is recorded', () => {
    tickets.mockReset();
    const { container } = ui({ purchaseCompleted: false });
    expect(container.firstChild).toBeNull();
    expect(tickets).not.toHaveBeenCalled();
  });
  it('is invisible while the feature is off or the customer has no active ticket', async () => {
    tickets.mockReset().mockResolvedValue({ status: 'off' });
    const a = ui(); await waitFor(() => expect(tickets).toHaveBeenCalled()); expect(a.container.firstChild).toBeNull(); a.unmount();
    tickets.mockReset().mockResolvedValue({ status: 'ready', tickets: [] });
    const b = ui(); await waitFor(() => expect(tickets).toHaveBeenCalled()); expect(b.container.firstChild).toBeNull();
  });
  it('states a failed check instead of hiding it', async () => {
    tickets.mockReset().mockResolvedValue({ status: 'error' });
    ui();
    expect(await screen.findByRole('alert')).toHaveTextContent('Tickets could not be checked');
  });
  it('applies a ticket against the purchase request key and shows the API result', async () => {
    tickets.mockReset().mockResolvedValue({ status: 'ready', tickets: [one] });
    redeem.mockReset().mockResolvedValue({ status: 'redeemed', discountMinor: 1000, payableMinor: 8000 });
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'Apply to this purchase' }));
    expect(redeem).toHaveBeenCalledWith('tok', 't1', 'key-1', 'b', 'br');
    expect(await screen.findByTestId('ticket-applied')).toHaveTextContent('Discount');
  });
  it('reports a refusal without changing anything', async () => {
    tickets.mockReset().mockResolvedValue({ status: 'ready', tickets: [one] });
    redeem.mockReset().mockResolvedValue({ status: 'denied' });
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'Apply to this purchase' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be applied');
  });
});
