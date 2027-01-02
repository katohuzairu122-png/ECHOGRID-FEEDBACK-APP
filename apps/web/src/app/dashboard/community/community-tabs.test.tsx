import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommunityTabs, type CommunityTab } from './community-tabs';

const path = vi.hoisted(() => ({ current: '/dashboard/community/posts' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));

const items: CommunityTab[] = [
  { href: '/dashboard/community', label: 'Community', icon: 'community' },
  { href: '/dashboard/community/participation', label: 'Participation', icon: 'participation' },
  { href: '/dashboard/community/posts', label: 'My Posts', icon: 'posts' },
  { href: '/dashboard/community/insights', label: 'Insights', icon: 'insights' },
  { href: '/dashboard/community/notices', label: 'Notices', icon: 'notices' },
];

describe('COMMUNITY-HUB-UX-02 icon navigation', () => {
  it('is five equal cells that never wrap or scroll on a phone', () => {
    render(<CommunityTabs items={items} label="Community sections" />);
    const nav = screen.getByRole('navigation', { name: 'Community sections' });
    expect(nav.className).toContain('grid-cols-5');
    for (const cls of ['flex-wrap', 'overflow-x-auto', 'overflow-x-scroll']) expect(nav.className).not.toContain(cls);
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
  });

  it('keeps every route, accessible name and tooltip, with a 44px minimum target and no inline label on phones', () => {
    render(<CommunityTabs items={items} label="Community sections" />);
    for (const item of items) {
      const link = screen.getByRole('link', { name: item.label });
      expect(link.getAttribute('href')).toBe(item.href);
      expect(link.getAttribute('title')).toBe(item.label);
      expect(link.className).toContain('min-h-11');
      expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(link.querySelector('span')?.className).toContain('hidden');
      expect(link.querySelector('span')?.className).toContain('sm:inline');
    }
  });

  it('marks only the current section, names it once below the row, and the longest matching route wins', () => {
    const { unmount } = render(<CommunityTabs items={items} label="Community sections" />);
    expect(screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('aria-label'))).toEqual(['My Posts']);
    expect(screen.getByTestId('community-active-section').textContent).toBe('My Posts');
    expect(screen.getByRole('link', { name: 'My Posts' }).className).toContain('text-brand-700');
    unmount();
    path.current = '/dashboard/community/notices/abc';
    render(<CommunityTabs items={items} label="Community sections" />);
    expect(screen.getByTestId('community-active-section').textContent).toBe('Notices');
    expect(screen.getByRole('link', { name: 'Community' }).getAttribute('aria-current')).toBeNull();
    path.current = '/dashboard/community/posts';
  });
});
