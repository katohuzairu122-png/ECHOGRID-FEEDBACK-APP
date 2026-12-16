import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../messages/en/platform.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ fail: false }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: () => undefined }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { status = 403; }
  return {
    ApiError,
    apiFetch: async () => {
      if (m.fail) throw new ApiError('denied');
      return { staff: [{ id: 'u1', fullName: 'Owner One', email: null, role: 'admin', status: 'active', lastLoginAt: null, isOwner: true, permissions: ['platform:moderation'] }, { id: 'u2', fullName: 'Sam', email: null, role: 'support', status: 'suspended', lastLoginAt: '2026-01-01T00:00:00Z', isOwner: false, permissions: [] }] };
    },
  };
});
vi.mock('next-intl/server', () => ({
  getFormatter: async () => ({ dateTime: () => 'date' }),
  getTranslations: async (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));
import StaffAccessPage from './page';

describe('PCC-18C staff access page (read-only)', () => {
  afterEach(() => { cleanup(); m.fail = false; });
  it('lists staff with role, status, owner mark and permissions, and offers no control that changes access', async () => {
    render(await StaffAccessPage());
    expect(screen.getAllByTestId('staff-card')).toHaveLength(2);
    expect(screen.getByText('Platform owner')).toBeTruthy();
    expect(screen.getByText('Suspended')).toBeTruthy();
    expect(screen.getByText(/platform:moderation/)).toBeTruthy();
    expect(document.querySelectorAll('button, form, input, select')).toHaveLength(0);
  });
  it('keeps a valid heading order (h1 page title, h2 per person) and an accessible list name (PCC-18E)', async () => {
    render(await StaffAccessPage());
    expect(screen.getAllByRole('heading').map((h) => h.tagName)).toEqual(['H1', 'H2', 'H2']);
    expect(screen.getByRole('list').getAttribute('aria-label')).toBe(platform.console.workspaces.staff);
    expect(screen.getByText('platform:moderation').getAttribute('dir')).toBe('ltr');
  });
  it('says the list is unavailable instead of an empty directory when the API refuses', async () => {
    m.fail = true;
    render(await StaffAccessPage());
    expect(screen.getByTestId('staff-unavailable').getAttribute('role')).toBe('status');
    expect(screen.queryByTestId('staff-card')).toBeNull();
  });
});
