import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import platform from '../../../../../messages/en/platform.json';
import common from '../../../../../messages/en/common.json';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ user: null as unknown, notFound: vi.fn(() => { throw new Error('NOT_FOUND'); }) }));
vi.mock('next/navigation', () => ({ notFound: m.notFound }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => m.user }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { platform, common });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));

import DepartmentPage from './page';

const show = async (department: string) => render(await DepartmentPage({ params: Promise.resolve({ department }) }));

describe('PCC-03 department workspace page', () => {
  afterEach(() => { cleanup(); m.user = null; });
  it('lists only the workspaces the role may see, with honest status', async () => {
    m.user = { platformRole: 'support' };
    await show('participants');
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(links).toContain('/platform/customers');
    expect(links).toContain('/platform/businesses');
    expect(links).not.toContain('/platform/business-verifications');
  });
  it('shows the empty-department message when the role may open no workspace in it', async () => {
    m.user = { platformRole: 'support' };
    await show('systemOperations');
    expect(screen.getByTestId('department-empty').textContent).toContain('scheduled');
  });
  it('is not found for an unknown department or a user with no platform role', async () => {
    m.user = { platformRole: 'admin' };
    await expect(show('nope')).rejects.toThrow('NOT_FOUND');
    m.user = { platformRole: null };
    await expect(show('network')).rejects.toThrow('NOT_FOUND');
  });
});
