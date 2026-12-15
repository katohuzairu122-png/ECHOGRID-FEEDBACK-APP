import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ integrity: null as unknown, fail: false }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => ({ platformRole: 'support' }) }));
vi.mock('./sanction-form', () => ({ SanctionForm: () => null }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { status = 500; }
  return {
    ApiError,
    apiFetch: async (path: string) => {
      if (path.endsWith('/history-integrity')) { if (m.fail) throw new ApiError('down'); return m.integrity; }
      return { id: 'c1', maskedPhone: '+1 ***', status: 'active', limitedUntil: null, suspendedUntil: null, businessCount: 1, warningCount: 1, joinedAt: '2026-01-01T00:00:00Z', history: [], management: null };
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

import PlatformCustomerDetailPage from './page';
const show = async () => render(await PlatformCustomerDetailPage({ params: Promise.resolve({ id: 'c1' }) }));

describe('PCC-18 customer history integrity indicator', () => {
  afterEach(() => { cleanup(); m.fail = false; m.integrity = null; });
  it('reports a verified chain as a status with the entry count', async () => {
    m.integrity = { valid: true, entries: 3, firstBrokenSequence: null, auditedEntries: 3, tailTruncationSuspected: false };
    await show();
    const el = screen.getByTestId('customer-history-integrity');
    expect(el.textContent).toContain('Entries: 3');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
  it('raises an alert naming the entry where the chain breaks', async () => {
    m.integrity = { valid: false, entries: 3, firstBrokenSequence: 2, auditedEntries: 3, tailTruncationSuspected: false };
    await show();
    const alert = screen.getByTestId('customer-history-integrity').querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('entry 2');
  });
  it('raises an alert when the audit trail holds more actions than the chain', async () => {
    m.integrity = { valid: true, entries: 1, firstBrokenSequence: null, auditedEntries: 2, tailTruncationSuspected: true };
    await show();
    expect(screen.getByTestId('customer-history-integrity').querySelector('[role="alert"]')?.textContent).toContain('newest entry may have been removed');
  });
  it('never claims the history is fine when the check cannot be read', async () => {
    m.fail = true;
    await show();
    const el = screen.getByTestId('customer-history-integrity');
    expect(el.textContent).toContain('Integrity check unavailable');
    expect(el.textContent).not.toMatch(/Verified/);
  });
});
