import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { Journey } from './journey';
import { WalletDemo } from './wallet-demo';
import { ShowcaseCarousel } from './showcase-carousel';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

describe('Journey (LP-05)', () => {
  it('shows six steps, switches panels, and never implies a QR scan earns benefits', async () => {
    renderWithIntl(<Journey />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(6);
    await userEvent.setup().click(tabs[3]!);
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/does not earn anything on its own/i);
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true');
  });
  it('supports arrow-key navigation', async () => {
    renderWithIntl(<Journey />);
    const user = userEvent.setup();
    screen.getAllByRole('tab')[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true');
  });
});

describe('WalletDemo (LP-06)', () => {
  it('is labelled demonstration data and states balances are never pooled', async () => {
    renderWithIntl(<WalletDemo />);
    expect(screen.getAllByText('Demonstration').length).toBeGreaterThan(0);
    expect(screen.getByText(/never combined across businesses/i)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Sample gym/ }));
    expect(screen.getByText('Reward available to redeem')).toBeInTheDocument();
  });
});

describe('ShowcaseCarousel (LP-03)', () => {
  it('renders business cards with join links and carousel controls', () => {
    render(
      <ShowcaseCarousel
        businesses={[{ name: 'Alpha Café', category: { key: 'cafe', name: 'Café' } }, { name: 'Beta', category: null }]}
        labels={{ region: 'Businesses', previous: 'Prev', next: 'Next', view: 'How to join' }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Businesses' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How to join: Alpha Café' })).toHaveAttribute('href', '/loyalty/join?q=Alpha%20Caf%C3%A9');
    expect(screen.getByText('Café')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prev' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });
});

describe('ShowcaseCarousel profile links (A11-WEB-2)', () => {
  it('opens the public profile page when the card has a handle', () => {
    render(
      <ShowcaseCarousel
        businesses={[{ handle: 'AbCdEfGhIjKlMnOpQrStUv', name: 'Alpha Café', category: null }]}
        labels={{ region: 'Businesses', previous: 'Prev', next: 'Next', view: 'View profile' }}
      />,
    );
    expect(screen.getByRole('link', { name: 'View profile: Alpha Café' })).toHaveAttribute('href', '/b/AbCdEfGhIjKlMnOpQrStUv');
  });
});
