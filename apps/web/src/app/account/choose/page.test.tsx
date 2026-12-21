import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../messages/en/auth.json';

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  apiFetch: vi.fn(),
  loadGlobalProfile: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('@/lib/global-profile-server', () => ({ loadGlobalProfile: mocks.loadGlobalProfile }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => {
    const t = (key: string) => (messages.accountChooser as Record<string, string>)[key] ?? key;
    return t;
  },
}));

import AccountChooserPage from './page';

const profile = { displayName: null, bio: null, avatarKey: null, fullName: null, maskedLogin: 'p***@example.com' };
const run = async (next?: string) => AccountChooserPage({ searchParams: Promise.resolve(next === undefined ? {} : { next }) });
const render1 = async (next?: string) => render(<NextIntlClientProvider locale="en" messages={{}}>{await run(next)}</NextIntlClientProvider>);

describe('account chooser (CX-29)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.apiFetch.mockResolvedValue({ id: 'u1' });
    mocks.loadGlobalProfile.mockResolvedValue(profile);
  });

  it('offers both workspaces only when both sessions are verified right now, as plain links', async () => {
    await render1();
    expect(screen.getByRole('link', { name: /Continue as a customer/ })).toHaveAttribute('href', '/loyalty/dashboard/loyalties');
    expect(screen.getByRole('link', { name: /Continue as a business/ })).toHaveAttribute('href', '/dashboard');
  });
  it('carries a safe same-role return path to the matching button only', async () => {
    await render1('/dashboard/team');
    expect(screen.getByRole('link', { name: /Continue as a business/ })).toHaveAttribute('href', '/dashboard/team');
    expect(screen.getByRole('link', { name: /Continue as a customer/ })).toHaveAttribute('href', '/loyalty/dashboard/loyalties');
  });
  it('ignores a malicious return path', async () => {
    await render1('https://evil.example/');
    expect(screen.getByRole('link', { name: /Continue as a business/ })).toHaveAttribute('href', '/dashboard');
  });
  it('fails closed: with only the customer session verified it opens My Loyalty, never the business area', async () => {
    mocks.apiFetch.mockRejectedValue(new Error('401'));
    await expect(run('/dashboard/team')).rejects.toThrow('REDIRECT:/loyalty/dashboard/loyalties');
  });
  it('fails closed: with only the business session verified it opens the dashboard', async () => {
    mocks.loadGlobalProfile.mockResolvedValue(null);
    await expect(run()).rejects.toThrow('REDIRECT:/dashboard');
  });
  it('sends a person with no verified session to sign in', async () => {
    mocks.apiFetch.mockRejectedValue(new Error('401'));
    mocks.loadGlobalProfile.mockResolvedValue(null);
    await expect(run()).rejects.toThrow('REDIRECT:/login');
  });
});
