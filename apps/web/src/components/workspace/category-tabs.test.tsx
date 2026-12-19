import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ pathname: '/platform/customers/reports' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname }));
import { CategoryTabs } from './category-tabs';

const groups = [
  { id: 'moderation', label: 'Moderation', items: [{ href: '/platform/customers/reports', label: 'Reports' }, { href: '/platform/customers/appeals', label: 'Appeals' }] },
  { id: 'customers', label: 'Customers', items: [{ href: '/platform/customers', label: 'Customers' }] },
];

describe('ADMIN-UX-01H category tabs', () => {
  it('shows the sibling workspaces of the current category and marks the current one', () => {
    const { container } = render(<CategoryTabs groups={groups} label="Related" />);
    expect(screen.getByRole('navigation', { name: 'Related: Moderation' })).toBeTruthy();
    const row = within(container.querySelector('ul.hidden') as HTMLElement);
    expect(row.getByRole('link', { name: 'Reports' })).toHaveAttribute('aria-current', 'page');
    expect(row.getByRole('link', { name: 'Appeals' })).not.toHaveAttribute('aria-current');
    // below 640 px the same links are offered as a dropdown showing the current item
    expect(screen.getByTestId('responsive-nav-menu').textContent).toContain('Reports');
  });
  it('renders nothing for a single-workspace category or an unrelated path', () => {
    state.pathname = '/platform/customers';
    const { container, rerender } = render(<CategoryTabs groups={groups} label="Related" />);
    expect(container.firstChild).toBeNull();
    state.pathname = '/platform';
    rerender(<CategoryTabs groups={groups} label="Related" />);
    expect(container.firstChild).toBeNull();
  });
});
