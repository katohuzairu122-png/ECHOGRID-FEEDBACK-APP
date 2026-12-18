import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ role: 'admin' as string | null, queue: [] as unknown[], status: 200, detail: {} as Record<string, unknown> }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => (m.role ? { platformRole: m.role } : null) }));
vi.mock('./[appealId]/decision-form', () => ({ AppealDecisionForm: () => <div data-testid="decision-form" /> }));
vi.mock('./[appealId]/reply-form', () => ({ AppealReplyForm: () => <div data-testid="reply-form" /> }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
  return { ApiError, apiFetch: async (path: string) => { if (m.status !== 200) throw new ApiError('x', m.status); return path.endsWith('/queue') ? m.queue : m.detail; } };
});
vi.mock('next-intl/server', () => ({
  getFormatter: async () => ({ dateTime: () => 'date' }),
  getTranslations: async (ns: string) => (key: string, params?: Record<string, unknown>) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v.replace(/\{(\w+)\}/g, (_, k: string) => String(params?.[k]));
  },
}));

import QueuePage from './page';
import DetailPage from './[appealId]/page';

const ID = '22222222-2222-4222-8222-222222222222';
const base = { id: ID, customerId: 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee', statement: 'It was a mistake, honestly.', status: 'submitted', submittedAt: '2026-01-01T00:00:00Z', reviewedAt: null, reviewReason: null, liftApplied: false, sanctionAction: 'suspend', sanctionReason: 'Fraud signals', sanctionCreatedAt: '2025-12-30T00:00:00Z' };
beforeEach(() => { m.role = 'admin'; m.status = 200; m.queue = []; m.detail = { ...base }; });
afterEach(cleanup);

describe('MASTER-02c customer appeal administration', () => {
  it('lists submitted appeals with a masked customer reference', async () => {
    m.queue = [{ id: ID, customerId: base.customerId, action: 'ban', submittedAt: base.submittedAt }];
    render(await QueuePage());
    const q = screen.getByTestId('appeals-queue');
    expect(q.textContent).toContain('Ban');
    expect(q.textContent).toContain('Customer cccccccc');
    expect(q.textContent).not.toContain(base.customerId);
    expect(q.querySelector('a')?.getAttribute('href')).toBe(`/platform/customers/appeals/${ID}`);
  });
  it('shows the empty and disabled states', async () => {
    render(await QueuePage());
    expect(screen.getByTestId('appeals-empty')).toBeTruthy();
    cleanup(); m.status = 404;
    render(await QueuePage());
    expect(screen.getByTestId('appeals-disabled')).toBeTruthy();
  });
  it('is administrator-only on both pages', async () => {
    for (const role of ['support', 'billing', null]) {
      m.role = role;
      await expect(QueuePage()).rejects.toThrow('NOT_FOUND');
      await expect(DetailPage({ params: Promise.resolve({ appealId: ID }) })).rejects.toThrow('NOT_FOUND');
    }
  });
  it('shows the statement, the sanction and the decision form while submitted', async () => {
    render(await DetailPage({ params: Promise.resolve({ appealId: ID }) }));
    expect(screen.getByTestId('decision-form')).toBeTruthy();
    expect(screen.getByTestId('appeal-detail').textContent).toContain('It was a mistake');
    expect(screen.getByTestId('appeal-detail').textContent).toContain('Fraud signals');
  });
  it('shows the resolution history and no form once decided', async () => {
    m.detail = { ...base, status: 'overturned', reviewedAt: '2026-01-02T00:00:00Z', reviewReason: 'Evidence error', liftApplied: true };
    render(await DetailPage({ params: Promise.resolve({ appealId: ID }) }));
    expect(screen.queryByTestId('decision-form')).toBeNull();
    const r = screen.getByTestId('appeal-resolution').textContent ?? '';
    expect(r).toContain('Overturned');
    expect(r).toContain('Evidence error');
    expect(r).toContain('lifted');
  });
  it('shows the appeal correspondence and a reply form to administrators', async () => {
    m.detail = { ...base, messages: [{ id: 'a', author: 'customer', body: 'More context here.', createdAt: '2026-01-02T00:00:00Z' }, { id: 'b', author: 'staff', body: 'Please confirm the date.', createdAt: '2026-01-03T00:00:00Z' }] };
    render(await DetailPage({ params: Promise.resolve({ appealId: ID }) }));
    const box = screen.getByTestId('appeal-messages');
    expect(box.textContent).toContain('More context here.');
    expect(box.textContent).toContain('Please confirm the date.');
    expect(box.textContent).toContain('Customer');
    expect(box.textContent).toContain('Reviewer');
    expect(screen.getByTestId('reply-form')).toBeTruthy();
  });
});
