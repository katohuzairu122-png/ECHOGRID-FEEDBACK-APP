import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import loyalty from '../../../messages/en/loyalty.json';

const save = vi.fn();
vi.mock('@/lib/actions/tcsa', () => ({ saveDiscoveryPreferencesAction: (...a: unknown[]) => save(...a) }));
import { DiscoveryPanel } from './discovery-panel';

const offer = { id: 'o1', businessId: 'b', audience: 'community', template: 'product_promotion', rewardMinor: 1500, currency: 'KWD', starts: 0, ends: 1, product: { name: 'Beans', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 } };
const ui = (prefs: Parameters<typeof DiscoveryPanel>[0]['prefs'], offers: Parameters<typeof DiscoveryPanel>[0]['offers'] = { status: 'ready', data: [] }) => render(
  <NextIntlClientProvider locale="en" messages={{ loyalty }}><DiscoveryPanel prefs={prefs} offers={offers} /></NextIntlClientProvider>,
);

describe('DiscoveryPanel (TCSA-09E)', () => {
  it('starts with both choices as the server reports them (off by default) and lists nothing when empty', () => {
    ui({ status: 'ready', data: { discoverCommunity: false, discoverNetwork: false } });
    expect((screen.getByLabelText(loyalty.customer.offers.discovery.community) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(loyalty.customer.offers.discovery.network) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('discovery-empty')).toBeTruthy();
  });
  it('saves only the two customer choices and confirms; discovered offers are read-only (no claim control)', async () => {
    save.mockReset(); save.mockResolvedValue({ ok: true });
    ui({ status: 'ready', data: { discoverCommunity: false, discoverNetwork: false } }, { status: 'ready', data: [offer] });
    expect(screen.getByTestId('discovered-o1').textContent).toContain('Beans');
    expect(screen.queryByRole('button', { name: /claim/i })).toBeNull();
    await userEvent.click(screen.getByLabelText(loyalty.customer.offers.discovery.community));
    await userEvent.click(screen.getByRole('button', { name: loyalty.customer.offers.discovery.save }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const form = save.mock.calls[0]![1] as FormData;
    expect([...form.keys()].sort()).toEqual(['discoverCommunity']);
    await waitFor(() => expect(screen.getByText(loyalty.customer.offers.discovery.saved)).toBeTruthy());
  });
  it('renders nothing while the feature is off and says unavailable on a failed read', () => {
    const a = ui({ status: 'off' });
    expect(a.container.firstChild).toBeNull();
    a.unmount();
    ui({ status: 'unavailable' });
    expect(screen.getByTestId('discovery-unavailable')).toBeTruthy();
  });
});
