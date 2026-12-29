import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import BusinessLayout from '@/app/dashboard/layout';
import CustomerLayout from '@/app/loyalty/dashboard/layout';
import PlatformLayout from '@/app/platform/layout';
import { getBusinesses } from '@/lib/business';
import { getCurrentUser } from '@/lib/platform';

const identity = vi.hoisted(() => ({ staff: false, customer: false, path: '/platform', role: null as string | null }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/cashier/host-guard', () => ({ keepStaffSurfacesOffCashierHost: async () => undefined }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error('redirect:' + path);
  },
  usePathname: () => identity.path,
  useRouter: () => ({ back: () => undefined, push: () => undefined, replace: () => undefined }),
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/session', () => ({
  hasSession: async () => identity.staff,
  isImpersonating: async () => false,
}));
vi.mock('@/lib/customer-session', () => ({
  hasCustomerSession: async () => identity.customer,
  // A synthetic unsigned token: guidance only reads its subject to scope browser-local tutorial progress.
  getCustomerToken: async () => (identity.customer ? 'e30.' + btoa(JSON.stringify({ sub: 'synthetic-customer' })) + '.sig' : undefined),
}));
vi.mock('@/lib/business', () => ({
  getBusinesses: vi.fn(async () => []),
  getActiveBusinessQuiet: async () => null,
}));
vi.mock('@/lib/platform', () => ({
  getCurrentUser: vi.fn(async () => ({ platformRole: identity.role })),
}));
vi.mock('@/lib/actions/auth', () => ({ logoutAction: vi.fn() }));
vi.mock('@/lib/actions/customer-auth', () => ({ customerLogoutAction: vi.fn() }));
vi.mock('@/components/language-selector', () => ({ LanguageSelector: () => <span data-testid="language-selector" /> }));
describe('authenticated workspace layout boundaries', () => {
  beforeEach(() => {
    identity.staff = false;
    identity.customer = false;
    identity.role = null;
    identity.path = '/platform';
    vi.clearAllMocks();
  });
  it('does not fetch business context before staff authentication', async () => {
    await expect(BusinessLayout({ children: null })).rejects.toThrow('redirect:/login');
    expect(getBusinesses).not.toHaveBeenCalled();
  });
  it('does not accept a customer session as staff authentication', async () => {
    identity.customer = true;
    await expect(BusinessLayout({ children: null })).rejects.toThrow('redirect:/login');
  });
  it('does not accept a staff session as customer authentication', async () => {
    identity.staff = true;
    await expect(CustomerLayout({ children: null })).rejects.toThrow('redirect:/loyalty/login');
  });
  it('adds Community to the customer navigation while keeping every existing destination', async () => {
    identity.customer = true;
    // The customer navigation now holds a client badge that reads its label from the i18n provider the app always has.
    const { container } = renderWithIntl(await CustomerLayout({ children: <p>Customer content</p> }));
    const sidebar = container.querySelector('aside')!;
    for (const href of [
      '/loyalty/dashboard/loyalties',
      '/loyalty/dashboard/community',
      '/loyalty/dashboard/surveys',
      '/loyalty/dashboard/settlements',
      '/support',
    ]) {
      expect(sidebar.querySelector('a[href="' + href + '"]'), href).toBeInTheDocument();
    }
    // CX-LOYALTY-UNIFIED-01: the separate My customer QR destination is gone; /qr only redirects.
    expect(sidebar.querySelector('a[href="/loyalty/dashboard/qr"]')).not.toBeInTheDocument();
    expect(sidebar.querySelector('button[type="submit"]')).toBeInTheDocument(); // logout stays available
    expect(sidebar.querySelector('[data-testid="language-selector"]')).toBeInTheDocument(); // shared language selector
    // Surveys is a destination now that a functioning Surveys interface exists (H2).
    expect(sidebar.querySelector('a[href="/loyalty/dashboard/surveys"]')).toBeInTheDocument();
  });
  it('puts Messages (then reward alerts) between Community and profile on desktop, and pins My Loyalty, Community, Messages and Account on mobile', async () => {
    identity.customer = true;
    identity.path = '/loyalty/dashboard/example-business/messages';
    const { container } = renderWithIntl(await CustomerLayout({ children: null }));
    const sidebar = container.querySelector('aside nav')!;
    const mobile = screen.getByRole('navigation', { name: 'customer' });
    expect(sidebar.parentElement).toHaveAttribute('data-ws-theme', 'dark');
    expect(mobile).toHaveAttribute('data-ws-theme', 'dark');
    const paths = (root: Element) => [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    const prefix = '/loyalty/dashboard';
    expect(paths(sidebar)).toEqual([
      // CX-LOYALTY-UNIFIED-01: My Loyalty (QR and cards) first, then discovery and community; account, tools and Help after.
      ...['loyalties', 'discover', 'community', 'messages', 'notifications', 'account', 'profile', 'settings', 'surveys', 'settlements', 'help']
        .map((part) => `${prefix}/${part}`),
      '/support',
      '/legal',
    ]);
    // CX-LOYALTY-UNIFIED-01 on mobile: four tabs, My Loyalty first; the fourth, Account, opens the permission-filtered menu.
    expect(paths(mobile)).toEqual(['loyalties', 'community', 'messages'].map((part) => `${prefix}/${part}`));
    for (const nav of [sidebar, mobile]) {
      expect(nav.querySelector('a[aria-current="page"]')).toHaveAttribute('href', `${prefix}/messages`);
    }
  });

  it('exposes Community exactly once; Feed, Points and Membership are sections inside it, not top-level entries', async () => {
    identity.customer = true;
    const { container } = renderWithIntl(await CustomerLayout({ children: <p>Customer content</p> }));
    const hrefs = Array.from(container.querySelector('aside')!.querySelectorAll('a[href]')).map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs.filter((h) => h === '/loyalty/dashboard/community')).toHaveLength(1);
    expect(hrefs.filter((h) => h?.startsWith('/loyalty/dashboard/community'))).toHaveLength(1);
    expect(hrefs.some((h) => /feed|points|membership/i.test(h ?? ''))).toBe(false);
  });
  it('requires staff authentication before reading platform identity', async () => {
    await expect(PlatformLayout({ children: null })).rejects.toThrow('redirect:/login');
    expect(getCurrentUser).not.toHaveBeenCalled();
  });
  it('denies platform presentation to ordinary authenticated business staff', async () => {
    identity.staff = true;
    render(await PlatformLayout({ children: <p>Private platform content</p> }));
    expect(screen.queryByText('Private platform content')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'title' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'backToDashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });
});
