import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommunityTabs } from './community-tabs';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/community/posts' }));

describe('Community tabs: one line, icons first', () => {
  const items = [
    { href: '/dashboard/community', label: 'Community', icon: 'community' as const },
    { href: '/dashboard/community/posts', label: 'My Posts', icon: 'posts' as const },
    { href: '/dashboard/community/notices', label: 'Notices', icon: 'notices' as const },
  ];
  it('never wraps, names every tab for assistive tech, and shows text only on the current tab', () => {
    render(<CommunityTabs items={items} label="Community sections" />);
    const nav = screen.getByRole('navigation', { name: 'Community sections' });
    expect(nav.className).toContain('flex-nowrap');
    expect(nav.className).not.toContain('flex-wrap');
    for (const item of items) expect(screen.getByRole('link', { name: item.label })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'My Posts' }).textContent).toBe('My Posts');
    expect(screen.getByRole('link', { name: 'Notices' }).textContent).toBe('');
    expect(screen.getByRole('link', { name: 'My Posts' }).getAttribute('aria-current')).toBe('page');
  });
});
