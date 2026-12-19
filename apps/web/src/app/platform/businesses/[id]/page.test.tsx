import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ role: 'admin' as 'admin' | 'support' }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => ({ platformRole: m.role }) }));
vi.mock('./participation-overview', () => ({ ParticipationOverview: () => <p>participation</p> }));
vi.mock('./exit-assessment', () => ({ ExitAssessment: () => <p>exit</p> }));
vi.mock('./status-form', () => ({ StatusForm: () => <p>status-form</p> }));
vi.mock('./impersonate-button', () => ({ ImpersonateButton: () => <button>impersonate</button> }));
vi.mock('@/components/workspace/entity-selector', () => ({ EntitySelector: ({ options }: { options: unknown[] }) => <p data-testid="selector">{options.length}</p> }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { status = 500; }
  return {
    ApiError,
    apiFetch: async (path: string) => {
      if (path.startsWith('/platform/businesses?')) return [{ id: 'b1', name: 'Cafe', slug: 'cafe' }];
      if (path.endsWith('/team')) return [{ id: 't1', userId: 'u1', userFullName: 'Ann', userEmail: 'a@example.test', roleName: 'Owner' }];
      if (path.startsWith('/platform/business-verifications/')) return { status: { state: 'verified', expiresAt: null } };
      return { id: 'b1', name: 'Cafe', slug: 'cafe', status: 'active', legalName: null, industry: null, defaultLocale: 'en', defaultCurrency: 'GBP', defaultTimezone: 'UTC', createdAt: '2026-01-01T00:00:00Z' };
    },
  };
});
vi.mock('next-intl/server', () => ({
  getFormatter: async () => ({ dateTime: () => 'date' }),
  getTranslations: async (ns: string) => (key: string, params?: Record<string, unknown>) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v.replace(/\{(\w+)\}/g, (_, k: string) => String(params?.[k]));
  },
}));

import BusinessDetailPage from './page';
const show = async (tab?: string) => render(await BusinessDetailPage({ params: Promise.resolve({ id: 'b1' }), searchParams: Promise.resolve(tab ? { tab } : {}) }));

describe('ADMIN-UX-01D business workspace tabs', () => {
  afterEach(() => { cleanup(); m.role = 'admin'; });
  it('lists the six sections as deep links and opens on the overview', async () => {
    await show();
    const hrefs = [...screen.getByTestId('workspace-tabs').querySelectorAll('ul.hidden a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['overview', 'verification', 'subscription', 'network', 'actions', 'history'].map((t) => `/platform/businesses/b1?tab=${t}`));
    expect(screen.queryByText('status-form')).toBeNull();
    expect(screen.getByTestId('selector').textContent).toBe('1');
  });
  it('actions shows the status form and impersonation to an administrator, only impersonation to support', async () => {
    await show('actions');
    expect(screen.getByText('status-form')).toBeTruthy();
    cleanup();
    m.role = 'support';
    await show('actions');
    expect(screen.queryByText('status-form')).toBeNull();
    expect(screen.getByText('impersonate')).toBeTruthy();
  });
  it('verification state is read for administrators only; support sees unavailable', async () => {
    await show('verification');
    expect(screen.getByTestId('business-verification-tab').textContent).toContain('Verified');
    cleanup();
    m.role = 'support';
    await show('verification');
    expect(screen.getByTestId('business-verification-tab').textContent).toContain('Not available.');
  });
});
