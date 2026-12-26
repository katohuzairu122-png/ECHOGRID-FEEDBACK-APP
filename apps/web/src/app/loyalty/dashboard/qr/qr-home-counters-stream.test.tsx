import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QrHomeCounters } from './qr-home-counters';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

describe('PERF-01 QR counter streaming states', () => {
  it('shows unknown values as unavailable during streaming, never as zero', () => {
    render(<QrHomeCounters counts={null} />);
    for (const key of ['memberships', 'rewards', 'coupons']) {
      const cell = within(screen.getByTestId(`qr-count-${key}`));
      expect(cell.getByLabelText(`${key}: countUnavailable`)).toHaveTextContent('—');
      expect(cell.queryByText('0')).toBeNull();
    }
  });

  it('distinguishes actual zeros from paginated lower bounds', () => {
    const { rerender } = render(
      <QrHomeCounters counts={{ memberships: 0, rewards: 0, coupons: 0, partial: false }} />,
    );
    expect(screen.getByTestId('qr-count-memberships')).toHaveTextContent('0');
    rerender(<QrHomeCounters counts={{ memberships: 3, rewards: 1, coupons: 2, partial: true }} />);
    expect(screen.getByTestId('qr-count-memberships')).toHaveTextContent('3+');
    expect(screen.getByTestId('qr-count-rewards')).toHaveTextContent('1+');
    expect(screen.getByTestId('qr-count-coupons')).toHaveTextContent('2+');
  });
});
