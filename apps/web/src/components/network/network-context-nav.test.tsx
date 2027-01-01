import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NetworkContextNav } from './network-context-nav';

let path = '/dashboard/network';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
const items = [
  { id: 'discover', href: '/dashboard/network', label: 'Discover' },
  { id: 'inquiries', href: '/dashboard/network/inquiries', label: 'Inquiries' },
  { id: 'settings', href: '/dashboard/network/settings', label: 'Network Settings' },
] as const;
const view = () => render(<NetworkContextNav title="B2B" label="Business Network navigation" collapseLabel="Collapse menu" expandLabel="Expand menu" items={items} />);

describe('NetworkContextNav', () => {
  it('derives the active destination from the route alone', () => {
    path = '/dashboard/network/catalogue';
    view();
    expect(screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['Network Settings']);
  });

  it('collapses and expands locally without a request', () => {
    path = '/dashboard/network';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    view();
    const toggle = screen.getByTestId('network-context-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.getByTestId('network-context-nav').getAttribute('data-collapsed')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Expand menu');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
