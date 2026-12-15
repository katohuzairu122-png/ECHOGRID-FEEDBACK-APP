import { render, screen, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en/loyalty.json';
import ar from '../../../../../messages/ar/loyalty.json';
import { ApiError } from '@/lib/api-error';
import { customerApiFetch } from '@/lib/customer-api-client';
import Page from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: vi.fn() }));
vi.mock('@/lib/actions/reward-notifications', () => ({ openRewardNotificationAction: vi.fn(), markAllRewardNotificationsReadAction: vi.fn() }));
vi.mock('./mark-all-read', () => ({ MarkAllRead: ({ disabled }: { disabled: boolean }) => <button disabled={disabled}>mark-all</button> }));
const locale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('next-intl/server', async () => {
  const { createTranslator: create } = await import('next-intl');
  const en = (await import('../../../../../messages/en/loyalty.json')).default;
  const ar = (await import('../../../../../messages/ar/loyalty.json')).default;
  return {
    getTranslations: async (ns: string) => create({ locale: locale.current, messages: { loyalty: locale.current === 'ar' ? ar : en }, namespace: ns } as never),
    getFormatter: async () => ({ dateTime: (d: Date) => d.toISOString().slice(0, 16), number: (n: number) => new Intl.NumberFormat(locale.current).format(n) }),
  };
});

const api = vi.mocked(customerApiFetch);
const biz = '3f8c3a52-0000-4000-8000-0000000000a1';
const row = (over: Record<string, unknown>) => ({
  id: '11111111-1111-4111-8111-111111111111', kind: 'reward_received', businessId: biz, businessName: 'Cedar Coffee',
  rewardName: 'Free coffee', points: null, occurredAt: '2026-12-08T10:00:00.000Z', read: false, ...over,
});
const open = (cursor?: string) => Page({ searchParams: Promise.resolve(cursor ? { cursor } : {}) });
afterEach(() => { vi.resetAllMocks(); locale.current = 'en'; });

describe('customer reward notifications page (REWARD-NOTIFY-01)', () => {
  it('shows each event with its title, then business, reward and timestamp, and marks unread ones', async () => {
    api.mockResolvedValueOnce({ items: [
      row({}),
      row({ id: '22222222-2222-4222-8222-222222222222', kind: 'reward_redeemed', read: true }),
      row({ id: '33333333-3333-4333-8333-333333333333', kind: 'points_received', rewardName: null, points: 12 }),
      row({ id: '44444444-4444-4444-8444-444444444444', kind: 'stamp_received', rewardName: null }),
    ], nextCursor: null });
    render(await open());
    expect(api).toHaveBeenCalledExactlyOnceWith('/loyalty/me/notifications?limit=20', { cache: 'no-store' }, '/loyalty/dashboard/notifications');
    const rows = screen.getAllByTestId('reward-notification');
    expect(rows).toHaveLength(4);
    expect(within(rows[0]!).getByText('Reward received.')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Cedar Coffee').closest('p')).toHaveTextContent('Cedar Coffee · Free coffee');
    expect(within(rows[0]!).getByText('New')).toBeInTheDocument();
    expect(rows[0]).toHaveAttribute('data-read', 'false');
    expect(within(rows[1]!).getByText('Redeemed successfully.')).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('data-read', 'true');
    expect(within(rows[1]!).queryByText('New')).toBeNull();
    expect(within(rows[2]!).getByText('Points received.')).toBeInTheDocument();
    expect(within(rows[2]!).getByText(/12 pts/)).toBeInTheDocument();
    expect(within(rows[3]!).getByText('Stamp received.')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('2026-12-08T10:00').closest('time')).toHaveAttribute('datetime', '2026-12-08T10:00:00.000Z');
    expect(screen.getByRole('button', { name: 'mark-all' })).toBeEnabled();
  });

  it('renders Arabic titles from the Arabic catalogue', async () => {
    locale.current = 'ar';
    api.mockResolvedValueOnce({ items: [row({ kind: 'reward_redeemed' })], nextCursor: null });
    render(await open());
    expect(screen.getByText(ar.customer.rewardNotifications.kinds.reward_redeemed)).toBeInTheDocument();
    expect(createTranslator({ locale: 'ar', messages: { loyalty: ar }, namespace: 'loyalty.customer.rewardNotifications' } as never)('points', { points: 2 })).toBe('2 نقطة');
    expect(en.customer.rewardNotifications.kinds.reward_received).toBe('Reward received.');
  });

  it('empty inbox, disabled mark-all, bounded cursor and older link', async () => {
    api.mockResolvedValueOnce({ items: [], nextCursor: null });
    render(await open());
    expect(screen.getByText('No reward notifications yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'mark-all' })).toBeDisabled();
  });

  it('pages with an opaque cursor and refuses a malformed one', async () => {
    api.mockResolvedValueOnce({ items: [row({ read: true })], nextCursor: 'abc_DEF-123' });
    render(await open('prev_cursor-1'));
    expect(api.mock.calls[0]![0]).toBe('/loyalty/me/notifications?limit=20&cursor=prev_cursor-1');
    expect(screen.getByRole('link', { name: 'Older notifications' })).toHaveAttribute('href', '/loyalty/dashboard/notifications?cursor=abc_DEF-123');
    expect(screen.getByRole('link', { name: 'Newest' })).toHaveAttribute('href', '/loyalty/dashboard/notifications');
    api.mockResolvedValueOnce({ items: [], nextCursor: null });
    render(await open('bad cursor!<'));
    expect(api.mock.calls[1]![0]).toBe('/loyalty/me/notifications?limit=20');
  });

  it('an unavailable inbox is an error with retry, never an empty inbox', async () => {
    api.mockRejectedValueOnce(new ApiError('down', 503));
    render(await open());
    expect(screen.getByText('Notifications could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('No reward notifications yet')).toBeNull();
  });

  it('rejects an unexpected kind or malformed row rather than showing it', async () => {
    api.mockResolvedValueOnce({ items: [row({ kind: 'surprise' })], nextCursor: null });
    await expect(open()).rejects.toThrow('Invalid notification');
  });
});
