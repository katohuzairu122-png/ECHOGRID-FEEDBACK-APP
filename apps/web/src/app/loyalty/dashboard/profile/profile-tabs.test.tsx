import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileTabs } from './profile-tabs';

const nav = vi.hoisted(() => ({ path: '/loyalty/dashboard/profile' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path, useRouter: () => ({ replace: vi.fn() }) }));

const BASE = '/loyalty/dashboard/profile';
const tabs = [
  { href: BASE, label: 'Edit your profile' },
  { href: `${BASE}/account`, label: 'Account information' },
  { href: `${BASE}/security`, label: 'Password and security' },
];

describe('ProfileTabs', () => {
  beforeEach(() => { nav.path = BASE; });

  it('renders every tab as its own link (a real page, not an anchor)', () => {
    render(<ProfileTabs tabs={tabs} label="Profile sections" baseHref={BASE} />);
    expect(screen.getByRole('navigation', { name: 'Profile sections' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account information' })).toHaveAttribute('href', `${BASE}/account`);
    expect(screen.getAllByRole('link').every((a) => !a.getAttribute('href')!.includes('#'))).toBe(true);
  });

  it('marks only the first tab current on the base path (the base is a prefix of every other tab)', () => {
    render(<ProfileTabs tabs={tabs} label="Profile sections" baseHref={BASE} />);
    expect(screen.getByRole('link', { name: 'Edit your profile' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Account information' })).not.toHaveAttribute('aria-current');
  });

  it('marks the matching section tab current, including on a trailing slash', () => {
    nav.path = `${BASE}/security/`;
    render(<ProfileTabs tabs={tabs} label="Profile sections" baseHref={BASE} />);
    expect(screen.getByRole('link', { name: 'Password and security' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Edit your profile' })).not.toHaveAttribute('aria-current');
  });
});
