import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import loyalty from '../../../messages/en/loyalty.json';

const offers = vi.fn();
const confirm = vi.fn();
vi.mock('@/lib/actions/unified-qr', () => ({ productOffersAction: (...a: unknown[]) => offers(...a), confirmProductSaleAction: (...a: unknown[]) => confirm(...a) }));
import { ProductPromotionsPanel } from './product-promotions-panel';

const ui = () => render(
  <NextIntlClientProvider locale="en" messages={{ loyalty }}>
    <ProductPromotionsPanel lookupToken="tok" businessId="b" branchId="br" />
  </NextIntlClientProvider>,
);
const offer = { ticketId: 't1', currency: 'KWD', remainingUnits: 2, product: { name: 'Espresso beans', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 } };

describe('ProductPromotionsPanel (merchant-attested sale)', () => {
  it('is invisible while the feature is off or the customer has no product ticket', async () => {
    offers.mockReset().mockResolvedValue({ status: 'off' });
    const a = ui(); await waitFor(() => expect(offers).toHaveBeenCalled()); expect(a.container.firstChild).toBeNull(); a.unmount();
    offers.mockReset().mockResolvedValue({ status: 'ready', offers: [] });
    const b = ui(); await waitFor(() => expect(offers).toHaveBeenCalled()); expect(b.container.firstChild).toBeNull();
  });
  it('states a failed check instead of hiding it', async () => {
    offers.mockReset().mockResolvedValue({ status: 'error' });
    ui();
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be checked');
  });
  it('sends the ticket, the units (capped at what is left) and the campaign price shown on screen, with one idempotency key per attempt', async () => {
    offers.mockReset().mockResolvedValue({ status: 'ready', offers: [offer] });
    confirm.mockReset().mockResolvedValue({ status: 'confirmed', saleId: 's', units: 2, discountMinor: 3000, payableMinor: 7000, currency: 'KWD' });
    ui();
    const units = await screen.findByLabelText('Units bought');
    await userEvent.clear(units); await userEvent.type(units, '9'); // above what is left for this customer
    await userEvent.click(screen.getByRole('button', { name: 'Confirm sale and apply promotion' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]!.slice(0, 4)).toEqual(['tok', 't1', 2, 3500]);
    expect(typeof confirm.mock.calls[0]![4]).toBe('string');
    expect(await screen.findByTestId('product-sale-confirmed')).toHaveTextContent('Discount');
  });
  it('reports exhausted and denied outcomes without confirming', async () => {
    offers.mockReset().mockResolvedValue({ status: 'ready', offers: [offer] });
    confirm.mockReset().mockResolvedValueOnce({ status: 'exhausted' }).mockResolvedValueOnce({ status: 'denied' });
    ui();
    const button = await screen.findByRole('button', { name: 'Confirm sale and apply promotion' });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('No promotional units are left');
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be applied');
    expect(screen.queryByTestId('product-sale-confirmed')).toBeNull();
  });
});
