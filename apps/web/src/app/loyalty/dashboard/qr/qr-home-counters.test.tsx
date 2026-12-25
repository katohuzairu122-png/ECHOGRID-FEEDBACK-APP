import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { QrHomeCounters } from './qr-home-counters';

describe('QrHomeCounters', () => {
  it('shows the three figures, with a plus sign when the wallet is partial', () => {
    renderWithIntl(<QrHomeCounters counts={{ memberships: 12, rewards: 3, coupons: 0, partial: true }} />);
    expect(screen.getByTestId('qr-count-memberships')).toHaveTextContent('12+Memberships');
    expect(screen.getByTestId('qr-count-rewards')).toHaveTextContent('3+Rewards');
    expect(screen.getByTestId('qr-count-coupons')).toHaveTextContent('0+Coupons');
  });

  it('shows unavailable, never zero, when the wallet could not be read', () => {
    renderWithIntl(<QrHomeCounters counts={null} />);
    for (const key of ['memberships', 'rewards', 'coupons']) expect(screen.getByTestId(`qr-count-${key}`)).toHaveTextContent('—');
    expect(screen.getByLabelText('Memberships: Unavailable')).toBeInTheDocument();
  });
});
