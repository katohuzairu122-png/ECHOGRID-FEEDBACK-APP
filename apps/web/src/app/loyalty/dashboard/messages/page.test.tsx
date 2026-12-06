import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { customerApiFetch } from '@/lib/customer-api-client';
import Inbox from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: vi.fn() }));
vi.mock('../[businessId]/messages/messages-load-failure', () => ({
  MessagesLoadFailure: ({ kind }: { kind: string }) => <p role="alert">{kind}</p>,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string, values?: { count: number }) => values ? `${values.count} ${key}` : key,
  getFormatter: async () => ({ dateTime: (d: Date) => d.toISOString() }),
}));

const assetId = '744255c3-0000-4000-8000-000000000001';
const item = {
  id: 'conversation-1', business: { id: 'business-1', name: 'Cedar Coffee', logoAssetId: assetId },
  lastMessageAt: '2026-12-06T10:00:00.000Z', lastMessagePreview: 'Your order is ready.', unreadCount: 2,
};
const api = vi.mocked(customerApiFetch);
const open = (offset?: string) => Inbox({ searchParams: Promise.resolve(offset ? { offset } : {}) });

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('customer business inbox', () => {
  it('lists business threads across loyalties, with only a nonzero unread count', async () => {
    vi.stubEnv('PUBLIC_MEDIA_BASE_URL', 'https://media.example.test/assets');
    api.mockResolvedValueOnce([item, {
      ...item, id: 'conversation-2', business: { id: 'business-2', name: 'Olive Bakery' },
      lastMessagePreview: null, unreadCount: 0,
    }]);
    const { container } = render(await open());
    expect(api).toHaveBeenCalledExactlyOnceWith('/messaging/me/conversations?limit=50&offset=0', { cache: 'no-store' }, '/loyalty/dashboard/messages');
    expect(screen.getByRole('link', { name: /Cedar Coffee.*Your order is ready.*2 unreadCount/ }))
      .toHaveAttribute('href', '/loyalty/dashboard/business-1/messages');
    expect(screen.getByRole('link', { name: /Olive Bakery/ })).not.toHaveTextContent('unreadCount');
    expect(container.querySelector('img')).toHaveAttribute('src', `https://media.example.test/assets/${assetId}`);
    expect(container.querySelector('time')).toHaveAttribute('datetime', item.lastMessageAt);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps paging bounded and preserves the direct return path when reauthenticating', async () => {
    api.mockResolvedValueOnce([]);
    render(await open('50'));
    expect(api).toHaveBeenCalledExactlyOnceWith('/messaging/me/conversations?limit=50&offset=50', { cache: 'no-store' }, '/loyalty/dashboard/messages?offset=50');
    expect(screen.getByRole('link', { name: 'newerConversations' })).toHaveAttribute('href', '/loyalty/dashboard/messages');
  });

  it('distinguishes no business conversations from an unavailable inbox', async () => {
    api.mockRejectedValueOnce(new ApiError('unavailable', 503));
    render(await open());
    expect(screen.getByRole('alert')).toHaveTextContent('unavailable');
    expect(screen.queryByText('emptyTitle')).not.toBeInTheDocument();
  });

  it('preserves authorization failures and redirects', async () => {
    const denied = new ApiError('denied', 403);
    const redirect = new Error('NEXT_REDIRECT');
    api.mockRejectedValueOnce(denied).mockRejectedValueOnce(redirect);
    await expect(open()).rejects.toBe(denied);
    await expect(open()).rejects.toBe(redirect);
  });
});
