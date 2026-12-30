import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

/**
 * SEC-CASHIER-R2 F9: the QR scanner page needs the camera, whose permission policy is fixed when a document loads. A
 * client-side (Next Link) transition into it keeps the previous page's policy, so the entry must be a full page load.
 */
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('next/link', () => ({
  default: ({ children, prefetch, ...props }: { children: React.ReactNode; prefetch?: boolean }) => (
    <a data-client-nav="true" data-prefetch={prefetch === undefined ? undefined : String(prefetch)} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/unread-store', () => ({ useUnreadCount: () => 0, subscribeUnread: () => () => undefined }));

import { WorkspaceNavigation } from './workspace-navigation';

const props = { home: '/dashboard', label: 'w', menuLabel: 'm', moreLabel: 'more', closeLabel: 'close', utilities: null };

describe('workspace navigation entries that need a fresh document', () => {
  it('renders a plain anchor (full page load) for hardNavigation items and client navigation for the rest', () => {
    const { container } = render(
      <WorkspaceNavigation
        {...props}
        items={[
          { href: '/dashboard', label: 'Home', icon: 'store' },
          { href: '/dashboard/loyalty/scan', label: 'Serve', icon: 'qr', hardNavigation: true },
        ]}
      />,
    );
    const scan = container.querySelector('aside a[href="/dashboard/loyalty/scan"]')!;
    const home = container.querySelector('aside a[href="/dashboard"]')!;
    expect(scan).not.toBeNull();
    expect(scan.getAttribute('data-client-nav')).toBeNull();
    expect(home.getAttribute('data-client-nav')).toBe('true');
  });

  it('does not eagerly prefetch newly relocated secondary destinations, while preserving client navigation', () => {
    const { container } = render(<WorkspaceNavigation {...props} items={[
      { href: '/dashboard/loyalty', label: 'Loyalty', icon: 'star' },
      { href: '/dashboard/loyalty/analytics', label: 'Loyalty analytics', icon: 'chart', menuOnly: true },
    ]} />);
    const primary = container.querySelector('aside nav a[href="/dashboard/loyalty"]');
    const secondary = container.querySelector('aside nav a[href="/dashboard/loyalty/analytics"]');
    expect(primary).toHaveAttribute('data-client-nav', 'true');
    expect(primary).not.toHaveAttribute('data-prefetch');
    expect(secondary).toHaveAttribute('data-client-nav', 'true');
    expect(secondary).toHaveAttribute('data-prefetch', 'false');
  });

  it('enters the cashier home (the camera page) with a full page load from both brand links', () => {
    const { container } = render(
      <WorkspaceNavigation
        {...props}
        home="/dashboard/loyalty/scan"
        items={[{ href: '/support', label: 'Support', icon: 'chat' }]}
      />,
    );
    const homes = container.querySelectorAll('a[href="/dashboard/loyalty/scan"]');
    expect(homes.length).toBe(2);
    homes.forEach((a) => expect(a.getAttribute('data-client-nav')).toBeNull());
  });

  it('keeps client navigation for an ordinary home', () => {
    const { container } = render(<WorkspaceNavigation {...props} items={[{ href: '/support', label: 'S', icon: 'chat' }]} />);
    container.querySelectorAll('a[href="/dashboard"]').forEach((a) => expect(a.getAttribute('data-client-nav')).toBe('true'));
  });
});
