import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { workspaceParentPath, BackButton } from './back-button';

let path = '/dashboard/branches/abc';
vi.mock('next/navigation', () => ({
  usePathname: () => path,
  useRouter: () => ({ back: vi.fn() }),
}));

describe('workspaceParentPath', () => {
  it('is null on the workspace home', () => {
    expect(workspaceParentPath('/dashboard/community', '/dashboard/community')).toBeNull();
    expect(workspaceParentPath('/', '/dashboard/community')).toBeNull();
  });
  it('returns the parent route for a nested page', () => {
    expect(workspaceParentPath('/dashboard/branches/abc', '/dashboard/community')).toBe('/dashboard/branches');
  });
  it('falls back to home for a top-level destination', () => {
    expect(workspaceParentPath('/dashboard/branches', '/dashboard/community')).toBe('/dashboard/community');
  });
  it('never leaves the workspace root', () => {
    expect(workspaceParentPath('/platform/businesses', '/platform')).toBe('/platform');
  });
});

describe('BackButton', () => {
  it('links to the parent route', () => {
    path = '/dashboard/branches/abc';
    render(<BackButton home="/dashboard/community" label="Back" />);
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/dashboard/branches');
  });
  it('renders nothing on home', () => {
    path = '/dashboard/community';
    const { container } = render(<BackButton home="/dashboard/community" label="Back" />);
    expect(container).toBeEmptyDOMElement();
  });
});
