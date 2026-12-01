'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { readRecentActivity, type RecentActivity } from './recent-activity-action';

export function RecentActivityPanel() {
  const t = useTranslations('loyalty.customer.qrActivity');
  const format = useFormatter();
  const [data, setData] = useState<RecentActivity | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await readRecentActivity();
      if (mounted.current) setData(result);
    } catch {
      if (mounted.current) {
        setData(null);
        setFailed(true);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm">{t('description')}</p>
      <Button disabled={busy} onClick={() => void refresh()}>{busy ? t('loading') : t('refresh')}</Button>
      {failed && <p role="alert">{t('unavailable')}</p>}
      {data && (
        <div aria-live="polite" className="space-y-3">
          {data.purchases.length + data.rewards.length + data.handovers.length === 0 && <p>{t('empty')}</p>}
          {data.purchases.map((p, i) => (
            <div key={i} className="rounded-md border p-3">
              <Link href={`/loyalty/dashboard/${encodeURIComponent(p.businessId)}`} className="font-medium underline">{p.businessName}</Link>
              <p>{p.status === 'confirmed' ? t('purchaseRecorded') : p.status === 'refunded' ? t('refunded') : t('reversed')}</p>
              <p className="text-sm">{format.dateTime(new Date(p.occurredAt), 'short')}</p>
              {p.status === 'confirmed' && p.points !== null && p.points > 0 && <p>{t('points', { points: p.points })}</p>}
              {p.status === 'confirmed' && p.stampRecorded && <p>{t('stamp')}</p>}
              {p.status === 'confirmed' && p.progressRecorded && <p>{t('progress')}</p>}
            </div>
          ))}
          {data.rewards.map((r, i) => (
            <div key={i} className="rounded-md border p-3">
              <p className="font-medium">{r.businessName} · {r.rewardName}</p>
              <p>{r.status === 'available' ? t('earned') : r.status === 'redeemed' ? t('handedOver') : r.status === 'expired' ? t('expired') : t('reversed')}</p>
              <p className="text-sm">{format.dateTime(new Date(r.redeemedAt ?? r.earnedAt), 'short')}</p>
            </div>
          ))}
          {data.handovers.map((r, i) => (
            <div key={i} className="rounded-md border p-3">
              <p className="font-medium">{r.businessName} · {r.rewardName}</p>
              <p>{t('handedOver')}</p>
              <p className="text-sm">{format.dateTime(new Date(r.confirmedAt), 'short')}</p>
            </div>
          ))}
        </div>
      )}
      <Link href="/loyalty/dashboard/loyalties" className="block text-sm underline">{t('loyalties')}</Link>
      <Link href="/loyalty/dashboard/community" className="block text-sm underline">{t('community')}</Link>
    </section>
  );
}
