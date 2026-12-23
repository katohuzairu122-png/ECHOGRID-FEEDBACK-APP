import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';
import { KioskCheckinsPanel } from './kiosk-checkins-panel';
import { KIOSK_CHECKINS_POLL_MS, parseKioskCheckins } from '@/lib/kiosk-checkins';

const row = (over: Record<string, unknown> = {}) => ({ id: '11111111-1111-4111-8111-111111111111', checkedInAt: '2026-12-23T10:00:00.000Z', displayName: 'Amina', tierName: 'Gold', points: 1250, redeemableRewardCount: 3, ...over });
const ok = (items: unknown[]) => new Response(JSON.stringify({ status: 'ok', items }), { status: 200 });
const show = (props: Partial<Parameters<typeof KioskCheckinsPanel>[0]> = {}, locale: 'en' | 'ar' = 'en') => render(
  <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ loyalty: locale === 'ar' ? ar : en }}>
      <KioskCheckinsPanel endpoint="/api/loyalty/kiosk-checkins" branchId="b1" businessKey="b1" disabled={false} onOpen={() => undefined} {...props} />
    </NextIntlClientProvider>
  </div>,
);
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('parseKioskCheckins', () => {
  it('keeps well-formed rows and drops unreadable ones instead of showing zero', () => {
    expect(parseKioskCheckins({ items: [row(), row({ id: 'x', points: 'many' }), row({ redeemableRewardCount: -1 })] })).toHaveLength(1);
    expect(parseKioskCheckins({})).toBeNull();
    expect(parseKioskCheckins(null)).toBeNull();
  });
});

describe('KioskCheckinsPanel (NGMP-06)', () => {
  it('shows name, tier, points and affordable rewards, and opens the selected check-in by id only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok([row()])));
    const onOpen = vi.fn();
    show({ onOpen });
    const button = await screen.findByTestId('kiosk-checkin-row');
    expect(button).toHaveTextContent('Amina');
    expect(button).toHaveTextContent('Gold · 1250 points');
    expect(button).toHaveTextContent('Rewards available: 3');
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
  });

  it('sends the branch, never caches, and falls back to generic labels for a missing name or tier', async () => {
    const fetchMock = vi.fn(async () => ok([row({ displayName: null, tierName: null })]));
    vi.stubGlobal('fetch', fetchMock);
    show();
    const button = await screen.findByTestId('kiosk-checkin-row');
    expect(button).toHaveTextContent('Customer');
    expect(button).toHaveTextContent('Member · 1250 points');
    expect(fetchMock).toHaveBeenCalledWith('/api/loyalty/kiosk-checkins?branchId=b1', expect.objectContaining({ cache: 'no-store' }));
  });

  it('shows an empty state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok([])));
    show();
    expect(await screen.findByTestId('kiosk-checkins-empty')).toHaveTextContent('No recent kiosk check-ins.');
  });

  it('removes every customer and the panel when the feature is off or access is lost (404, 401, 403)', async () => {
    for (const status of [404, 401, 403]) {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok([row()]))
        .mockResolvedValue(new Response('{}', { status }));
      vi.stubGlobal('fetch', fetchMock);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      show();
      await screen.findByTestId('kiosk-checkin-row');
      await act(async () => { await vi.advanceTimersByTimeAsync(KIOSK_CHECKINS_POLL_MS + 50); });
      await waitFor(() => expect(screen.queryByTestId('kiosk-checkins')).toBeNull());
      expect(document.body.textContent).not.toContain('Amina');
      cleanup(); vi.useRealTimers();
    }
  });

  it('shows an error state on a malformed answer, with an alert, and keeps no stale customer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error' }), { status: 502 })));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.queryByTestId('kiosk-checkin-row')).toBeNull();
  });

  it('polls on an interval, cancels the request in flight on unmount, and stops polling when the tab is hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => { signals.push(init!.signal as AbortSignal); return ok([row()]); });
    vi.stubGlobal('fetch', fetchMock);
    const view = show();
    await screen.findByTestId('kiosk-checkin-row');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(KIOSK_CHECKINS_POLL_MS + 50); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(KIOSK_CHECKINS_POLL_MS * 3); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    view.unmount();
    expect(signals.at(-1)!.aborted).toBe(true);
  });

  it('disables selection while another action is pending', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok([row()])));
    show({ disabled: true });
    expect(await screen.findByTestId('kiosk-checkin-row')).toBeDisabled();
  });

  it('renders in Arabic right-to-left without an overflowing fixed layout', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok([row()])));
    show({}, 'ar');
    const button = await screen.findByTestId('kiosk-checkin-row');
    expect(button.className).toContain('min-w-0');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('تسجيلات الوصول الأخيرة');
  });
});
