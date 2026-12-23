'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { KIOSK_CHECKINS_BACKOFF_MS, KIOSK_CHECKINS_POLL_MS, KIOSK_CHECKINS_TIMEOUT_MS, parseKioskCheckins, type KioskCheckinItem } from '@/lib/kiosk-checkins';

type View = { name: 'loading' } | { name: 'ready'; items: KioskCheckinItem[] } | { name: 'error' } | { name: 'hidden' };

/**
 * NGMP-06: "Recent kiosk check-ins" inside the Serve Customers workspace. Selecting a row hands the check-in id to the parent, which opens the customer in the
 * EXISTING serving workflow (the API re-verifies the check-in). Cheap by design: it polls only while the tab is visible, cancels any request still in flight when
 * it starts another or unmounts, backs off after a failure, and holds no customer data once access is lost, the feature is off or the business or branch changes
 * (the parent keys this component by business and branch, and every non-ok answer clears the list at once).
 */
export function KioskCheckinsPanel({ endpoint, branchId, businessKey, disabled, onOpen }: {
  endpoint: string; branchId: string | null; businessKey: string; disabled: boolean; onOpen: (checkinId: string) => void;
}) {
  const t = useTranslations('loyalty.staff.serve.kioskCheckins');
  const [view, setView] = useState<View>({ name: 'loading' });
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const mine = ++generation.current;
    const timeout = setTimeout(() => controller.abort(), KIOSK_CHECKINS_TIMEOUT_MS);
    let next = KIOSK_CHECKINS_POLL_MS;
    try {
      const res = await fetch(`${endpoint}${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`, { cache: 'no-store', signal: controller.signal, credentials: 'same-origin' });
      if (mine !== generation.current) return;
      if (res.status === 404 || res.status === 401 || res.status === 403) { setView({ name: 'hidden' }); return; }
      const body: unknown = await res.json().catch(() => null);
      const items = res.ok && (body as { status?: string } | null)?.status === 'ok' ? parseKioskCheckins(body) : null;
      if (items) setView({ name: 'ready', items }); else { setView({ name: 'error' }); next = KIOSK_CHECKINS_BACKOFF_MS; }
    } catch {
      if (mine !== generation.current) return;
      setView({ name: 'error' }); next = KIOSK_CHECKINS_BACKOFF_MS;
    } finally {
      clearTimeout(timeout);
    }
    if (mine === generation.current && document.visibilityState === 'visible') timerRef.current = setTimeout(() => void load(), next);
  }, [endpoint, branchId]);

  useEffect(() => {
    setView({ name: 'loading' });
    void load();
    const onVisibility = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (document.visibilityState === 'visible') void load(); else { generation.current += 1; abortRef.current?.abort(); }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      generation.current += 1;
      document.removeEventListener('visibilitychange', onVisibility);
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [load, businessKey]);

  if (view.name === 'hidden') return null;
  return (
    <section aria-labelledby="kiosk-checkins-heading" className="min-w-0 space-y-2" data-testid="kiosk-checkins">
      <div className="flex items-center justify-between gap-2">
        <h2 id="kiosk-checkins-heading" className="text-base font-semibold">{t('title')}</h2>
        <button type="button" className="text-sm underline" onClick={() => { if (timerRef.current) clearTimeout(timerRef.current); void load(); }}>{t('refresh')}</button>
      </div>
      {view.name === 'loading' ? <p role="status" className="text-sm text-neutral-600">{t('loading')}</p> : null}
      {view.name === 'error' ? <p role="alert" className="text-sm text-amber-800">{t('error')}</p> : null}
      {view.name === 'ready' && view.items.length === 0 ? <p className="text-sm text-neutral-600" data-testid="kiosk-checkins-empty">{t('empty')}</p> : null}
      {view.name === 'ready' && view.items.length > 0 ? (
        <ul className="divide-y rounded-md border">
          {view.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpen(item.id)}
                className="flex min-h-14 w-full min-w-0 items-center justify-between gap-3 px-3 py-2 text-start disabled:opacity-60"
                data-testid="kiosk-checkin-row"
              >
                <span className="min-w-0">
                  <strong className="block break-words"><bdi>{item.displayName ?? t('unnamed')}</bdi></strong>
                  <span className="block break-words text-sm text-neutral-600"><bdi>{item.tierName ?? t('memberTier')}</bdi> · {t('points', { points: item.points })}</span>
                  <span className="block text-sm text-neutral-600">{t('rewards', { count: item.redeemableRewardCount })}</span>
                </span>
                <span aria-hidden="true" className="shrink-0 rtl:rotate-180">›</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
