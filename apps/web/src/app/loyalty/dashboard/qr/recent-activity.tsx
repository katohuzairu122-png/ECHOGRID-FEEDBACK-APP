'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { readRecentActivity, type RecentActivity } from './recent-activity-action';

const AUTO_REFRESH_INTERVAL_MS = 15_000;
const AUTO_REFRESH_WINDOW_MS = 120_000;
const AUTO_REFRESH_LIMIT = 7;

function activityKeys(data: RecentActivity): Set<string> {
  return new Set([
    ...data.purchases.map(
      (item) =>
        `purchase:${item.businessId}:${item.occurredAt}:${item.status}:${item.points}:${item.stampRecorded}:${item.progressRecorded}`,
    ),
    ...data.rewards.map(
      (item) =>
        `reward:${item.businessId}:${item.rewardName}:${item.earnedAt}:${item.redeemedAt}:${item.status}`,
    ),
    ...data.handovers.map(
      (item) => `handover:${item.businessId}:${item.rewardName}:${item.confirmedAt}`,
    ),
  ]);
}

export function RecentActivityPanel() {
  const t = useTranslations('loyalty.customer.qrActivity');
  const format = useFormatter();
  const [data, setData] = useState<RecentActivity | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [updated, setUpdated] = useState(false);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const previousKeys = useRef<Set<string> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await readRecentActivity();
      if (mounted.current) {
        const nextKeys = activityKeys(result);
        setUpdated(
          previousKeys.current !== null &&
            [...nextKeys].some((key) => !previousKeys.current?.has(key)),
        );
        previousKeys.current = nextKeys;
        setData(result);
      }
    } catch {
      if (mounted.current) {
        setFailed(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const startedAt = Date.now();
    let checks = 0;
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt >= AUTO_REFRESH_WINDOW_MS || checks >= AUTO_REFRESH_LIMIT) {
        window.clearInterval(timer);
        return;
      }
      if (document.visibilityState === 'visible') {
        checks += 1;
        void refresh();
      }
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-busy={busy}>
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm">{t('description')}</p>
      <p className="text-xs text-neutral-600">{t('autoRefresh')}</p>
      <Button disabled={busy} onClick={() => void refresh()}>
        {busy ? t('loading') : t('refresh')}
      </Button>
      {failed && <p role="alert">{t('unavailable')}</p>}
      {updated && (
        <p role="status" aria-live="polite">
          {t('updated')}
        </p>
      )}
      {data && (
        <div aria-live="polite" className="space-y-3">
          {data.purchases.length + data.rewards.length + data.handovers.length === 0 && (
            <p>{t('empty')}</p>
          )}
          {data.purchases.map((p, i) => (
            <div key={i} className="rounded-md border p-3">
              <Link
                href={`/loyalty/dashboard/${encodeURIComponent(p.businessId)}`}
                className="font-medium underline"
              >
                {p.businessName}
              </Link>
              <p>
                {p.status === 'confirmed'
                  ? t('purchaseRecorded')
                  : p.status === 'refunded'
                    ? t('refunded')
                    : t('reversed')}
              </p>
              <p className="text-sm">{format.dateTime(new Date(p.occurredAt), 'short')}</p>
              {p.status === 'confirmed' && p.points !== null && p.points > 0 && (
                <p>{t('points', { points: p.points })}</p>
              )}
              {p.status === 'confirmed' && p.stampRecorded && <p>{t('stamp')}</p>}
              {p.status === 'confirmed' && p.progressRecorded && <p>{t('progress')}</p>}
            </div>
          ))}
          {data.rewards.map((r, i) => (
            <div key={i} className="rounded-md border p-3">
              <p className="font-medium">
                {r.businessName} · {r.rewardName}
              </p>
              <p>
                {r.status === 'available'
                  ? t('earned')
                  : r.status === 'redeemed'
                    ? t('handedOver')
                    : r.status === 'expired'
                      ? t('expired')
                      : t('reversed')}
              </p>
              <p className="text-sm">
                {format.dateTime(new Date(r.redeemedAt ?? r.earnedAt), 'short')}
              </p>
            </div>
          ))}
          {data.handovers.map((r, i) => (
            <div key={i} className="rounded-md border p-3">
              <p className="font-medium">
                {r.businessName} · {r.rewardName}
              </p>
              <p>{t('handedOver')}</p>
              <p className="text-sm">{format.dateTime(new Date(r.confirmedAt), 'short')}</p>
            </div>
          ))}
        </div>
      )}
      <Link href="/loyalty/dashboard/loyalties" className="block text-sm underline">
        {t('loyalties')}
      </Link>
      <Link href="/loyalty/dashboard/community" className="block text-sm underline">
        {t('community')}
      </Link>
    </section>
  );
}
