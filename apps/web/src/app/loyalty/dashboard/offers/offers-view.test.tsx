import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import loyalty from '../../../../../messages/en/loyalty.json';
import { OffersView } from './offers-view';

vi.mock('./offer-action-button', () => ({ OfferActionButton: ({ kind, id }: { kind: string; id: string }) => <button>{kind}-{id}</button> }));
const wrap = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="en" messages={{ loyalty }} formats={{ dateTime: { short: { dateStyle: 'short' } } }}>{ui}</NextIntlClientProvider>);
const offer = { id: 'o1', businessId: 'b', template: 'referral', rewardMinor: 500, currency: 'USD', starts: 0, ends: 4e12, rules: [{ kind: 'referral' as const, count: 2 }] };

describe('OffersView', () => {
  it('says "not available" when the feature is off and never shows an empty list for a failed read', () => {
    wrap(<OffersView offers={{ status: 'off' }} tickets={{ status: 'off' }} />);
    expect(screen.getByRole('status').getAttribute('data-state')).toBe('off');
  });
  it('a failed read is stated, not an empty list', () => {
    wrap(<OffersView offers={{ status: 'unavailable' }} tickets={{ status: 'ready', data: [] }} />);
    expect(screen.queryByTestId('offers-empty')).toBeNull();
    expect(screen.getByRole('status').getAttribute('data-state')).toBe('unavailable');
  });
  it('offers a claim only where no live ticket exists, and activation only for claimed tickets', () => {
    wrap(<OffersView offers={{ status: 'ready', data: [offer, { ...offer, id: 'o2' }] }} tickets={{ status: 'ready', data: [{ id: 't1', publicationId: 'o2', businessId: 'b', state: 'claimed', claimedAt: '2026-01-01T00:00:00Z' }, { id: 't2', publicationId: 'o3', businessId: 'b', state: 'active', claimedAt: '2026-01-01T00:00:00Z' }] }} />);
    expect(screen.getByText('claim-o1')).toBeTruthy();
    expect(screen.queryByText('claim-o2')).toBeNull();
    expect(screen.getByText('activate-t1')).toBeTruthy();
    expect(screen.queryByText('activate-t2')).toBeNull();
    expect(screen.getAllByText('Reward: $5.00')).toHaveLength(2);
  });
  it('shows a product promotion by name and price, without a generic reward line or a purchase rule', () => {
    const product = { name: 'Espresso beans', description: 'House blend', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 };
    wrap(<OffersView offers={{ status: 'ready', data: [{ ...offer, id: 'p1', template: 'product_promotion', rewardMinor: 1500, currency: 'KWD', product, rules: [{ kind: 'purchase' as const, count: 1 }] }] }} tickets={{ status: 'ready', data: [] }} />);
    const card = screen.getByTestId('product-p1');
    expect(card).toHaveTextContent('Espresso beans');
    expect(card).toHaveTextContent('Promotional price');
    expect(card).toHaveTextContent('Limit per customer: 2');
    expect(screen.queryByText(/Purchases to make/)).toBeNull();
  });
});

