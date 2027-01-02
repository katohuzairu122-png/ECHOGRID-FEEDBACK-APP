import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContextTitle } from './context-title';

const path = vi.hoisted(() => ({ current: '/dashboard/community/posts' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));

const items = [{ href: '/dashboard/community', label: 'Tentaship Loyalty' }, { href: '/dashboard/loyalty', label: 'Loyalty' }];

describe('ContextTitle brand line (COMMUNITY-HUB-UX-01)', () => {
  it('omits the compact logo line when the title is already the platform name', () => {
    render(<ContextTitle mobileBrand brandTitle="Tentaship Loyalty" items={items} fallback="Business" />);
    expect(screen.getByTestId('context-title').textContent).toBe('Tentaship Loyalty');
    expect(screen.queryByTestId('workspace-brand')).toBeNull();
  });
  it('keeps the logo line above every other workspace title', () => {
    path.current = '/dashboard/loyalty';
    render(<ContextTitle mobileBrand brandTitle="Tentaship Loyalty" items={items} fallback="Business" />);
    expect(screen.getByTestId('workspace-brand')).toBeTruthy();
    expect(screen.getByTestId('context-title').textContent).toBe('Loyalty');
    path.current = '/dashboard/community/posts';
  });
});
