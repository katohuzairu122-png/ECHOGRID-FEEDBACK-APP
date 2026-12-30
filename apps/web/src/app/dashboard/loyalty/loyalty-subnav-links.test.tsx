import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoyaltySubnavLinks } from './loyalty-subnav-links';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/loyalty/rewards/reward-1' }));

describe('LoyaltySubnavLinks', () => {
  it('marks the most specific active loyalty subsection on detail pages, preserving all links', () => {
    const { container } = render(
        <LoyaltySubnavLinks label="Loyalty sections" items={[
          { href: '/dashboard/loyalty', label: 'Accounts' },
          { href: '/dashboard/loyalty/tiers', label: 'Tiers' },
          { href: '/dashboard/loyalty/rewards', label: 'Rewards' },
          { href: '/dashboard/loyalty/scan', label: 'Customer QR' },
          { href: '/dashboard/settlements', label: 'Orphan settlement' },
        ]} />,
    );
    const row = within(container.querySelector('ul.hidden') as HTMLElement);
    const links = row.getAllByRole('link');
    expect(links).toHaveLength(5);
    expect(screen.getByRole('navigation', { name: 'Loyalty sections' })).toBeInTheDocument();
    expect(row.getByRole('link', { name: 'Rewards' })).toHaveAttribute('aria-current', 'page');
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(1);
    expect(row.getByRole('link', { name: 'Accounts' })).not.toHaveAttribute('aria-current');
  });
});

it('marks the parent Cards & Rewards section and renders only its subroutes', () => {
  const { container } = render(<LoyaltySubnavLinks label="Loyalty sections" detailLabel="Within section" items={[
    { href: '/dashboard/loyalty/programme', label: 'Programmes', matchHrefs: ['/dashboard/loyalty/programme', '/dashboard/loyalty/tiers'], children: [{ href: '/dashboard/loyalty/programme', label: 'Programme' }, { href: '/dashboard/loyalty/tiers', label: 'Tiers' }] },
    { href: '/dashboard/loyalty/card', label: 'Cards & Rewards', matchHrefs: ['/dashboard/loyalty/card', '/dashboard/loyalty/rewards'], children: [{ href: '/dashboard/loyalty/card', label: 'Card' }, { href: '/dashboard/loyalty/rewards', label: 'Rewards' }] },
  ]} />);
  const rows = container.querySelectorAll('ul.hidden');
  expect(rows).toHaveLength(2);
  expect(within(rows[0] as HTMLElement).getByRole('link', { name: 'Cards & Rewards' })).toHaveAttribute('aria-current', 'page');
  expect(within(rows[1] as HTMLElement).getByRole('link', { name: 'Rewards' })).toHaveAttribute('aria-current', 'page');
  expect(within(rows[1] as HTMLElement).queryByRole('link', { name: 'Tiers' })).not.toBeInTheDocument();
});
