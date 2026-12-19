import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import platform from '../../../messages/en/platform.json';
import common from '../../../messages/en/common.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ role: 'admin' as 'admin' | 'support' | 'billing' }));
vi.mock('@/lib/api-client', () => ({ apiFetch: async () => [] , ApiError: class extends Error {} }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: () => undefined }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => ({ platformRole: m.role, impersonatedBy: null }) }));
vi.mock('./command-centre-stats', () => ({ CommandCentreStats: () => <p>stats</p> }));
vi.mock('./recent-registration-attention', () => ({ RecentRegistrationAttention: () => <p>recent</p> }));
vi.mock('@/lib/actions/auth', () => ({ logoutAction: async () => undefined }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform, common });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));
import PlatformHomePage from './page';

describe('ADMIN-UX-01C unified administration dashboard', () => {
  afterEach(cleanup);
  it('shows the eight categories as expandable rows and links every workspace the role may open', async () => {
    render(await PlatformHomePage());
    const ids = ['business', 'customers', 'moderation', 'billing', 'network', 'publishing', 'legal', 'operations'];
    for (const id of ids) expect(screen.getByTestId(`admin-category-${id}`).tagName).toBe('DETAILS');
    expect(within(screen.getByTestId('admin-category-moderation')).getByRole('link', { name: 'Account reports' })).toHaveAttribute('href', '/platform/customers/reports');
    expect(within(screen.getByTestId('admin-category-operations')).getAllByRole('link').length).toBeGreaterThan(2);
  });
  it('never widens access: a billing role sees only the categories the registry lists for it', async () => {
    m.role = 'billing';
    render(await PlatformHomePage());
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/platform/billing');
    expect(hrefs).not.toContain('/platform/staff');
    expect(hrefs).not.toContain('/platform/customers/reports');
    m.role = 'admin';
  });
});
