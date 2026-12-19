import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ role: 'admin' as string | null, queue: [] as unknown[], status: 200, detail: {} as Record<string, unknown> }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => (m.role ? { platformRole: m.role } : null) }));
vi.mock('./[reportId]/review-form', () => ({ ReportReviewForm: () => <div data-testid="review-form" /> }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
  return {
    ApiError,
    apiFetch: async (path: string) => {
      if (m.status !== 200) throw new ApiError('x', m.status);
      return path.endsWith('/queue') ? m.queue : m.detail;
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

import AccountQueuePage from './page';
const QueuePage = (reason?: string) => AccountQueuePage({ searchParams: Promise.resolve(reason ? { reason } : {}) });
import DetailPage from './[reportId]/page';

const ID = '11111111-1111-4111-8111-111111111111';
const base = { id: ID, businessId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', accountId: 'ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee', reasonCode: 'threats', reason: 'Message threatened staff', purchaseEventId: null, status: 'open', createdAt: '2026-01-01T00:00:00Z', reviewedAt: null, reviewReason: null };

beforeEach(() => { m.role = 'admin'; m.status = 200; m.queue = []; m.detail = { ...base }; });
afterEach(cleanup);

describe('MASTER-02a account report administration', () => {
  it('lists open reports with a reason, short business reference and a review link', async () => {
    m.queue = [{ id: ID, businessId: base.businessId, reasonCode: 'threats', createdAt: base.createdAt }];
    render(await QueuePage());
    const q = screen.getByTestId('account-reports-queue');
    expect(q.textContent).toContain('Threats');
    expect(q.textContent).toContain('Business aaaaaaaa');
    expect(q.textContent).not.toContain(base.businessId);
    expect(q.querySelector('a')?.getAttribute('href')).toBe(`/platform/customers/reports/${ID}`);
  });
  it('filters by report type (ADMIN-UX-01F) and never exposes a reporter', async () => {
    m.queue = [
      { id: ID, businessId: base.businessId, reasonCode: 'threats', createdAt: base.createdAt },
      { id: '22222222-2222-4222-8222-222222222222', businessId: base.businessId, reasonCode: 'hate_or_harassment', createdAt: base.createdAt },
    ];
    render(await QueuePage());
    expect(screen.getByTestId('account-reports-filter')).toBeTruthy();
    expect(screen.getByTestId('account-reports-queue').querySelectorAll('li')).toHaveLength(2);
    cleanup();
    render(await QueuePage('threats'));
    const q = screen.getByTestId('account-reports-queue');
    expect(q.querySelectorAll('li')).toHaveLength(1);
    expect(q.textContent).not.toMatch(/reporter/i);
  });
  it('shows the empty state and the disabled state', async () => {
    render(await QueuePage());
    expect(screen.getByTestId('account-reports-empty')).toBeTruthy();
    cleanup(); m.status = 404;
    render(await QueuePage());
    expect(screen.getByTestId('account-reports-disabled')).toBeTruthy();
  });
  it('is administrator only: support, billing and signed-out users get not-found on both pages', async () => {
    for (const role of ['support', 'billing', null]) {
      m.role = role;
      await expect(QueuePage()).rejects.toThrow('NOT_FOUND');
      await expect(DetailPage({ params: Promise.resolve({ reportId: ID }) })).rejects.toThrow('NOT_FOUND');
    }
  });
  it('shows the review form while a report is open', async () => {
    render(await DetailPage({ params: Promise.resolve({ reportId: ID }) }));
    expect(screen.getByTestId('review-form')).toBeTruthy();
    expect(screen.getByTestId('account-report-detail').textContent).toContain('Message threatened staff');
  });
  it('shows the recorded outcome and no form once a report is closed', async () => {
    m.detail = { ...base, status: 'dismissed', reviewedAt: '2026-01-02T00:00:00Z', reviewReason: 'No evidence' };
    render(await DetailPage({ params: Promise.resolve({ reportId: ID }) }));
    expect(screen.queryByTestId('review-form')).toBeNull();
    expect(screen.getByTestId('account-report-resolution').textContent).toContain('No evidence');
    expect(screen.getByTestId('account-report-resolution').textContent).toContain('Dismissed');
  });
  it('treats an unavailable report as not found', async () => {
    m.status = 404;
    await expect(DetailPage({ params: Promise.resolve({ reportId: ID }) })).rejects.toThrow('NOT_FOUND');
  });
});
