'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { parseRecentRegistrations, type RecentRegistrations } from '@/lib/recent-registrations';

/** Rolling 24-hour activity, not a personal unread inbox. Poll only while the console home is visible. */
export function RecentRegistrationAttention() {
  const t = useTranslations('platform.home');
  const cc = useTranslations('platform.console.cc');
  const format = useFormatter();
  const [data, setData] = useState<RecentRegistrations | null>(null);

  useEffect(() => {
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    async function refresh() {
      if (stopped || request || document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch('/api/platform/recent-registrations', {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Registration activity unavailable');
        const next = parseRecentRegistrations(await response.json());
        if (!next) throw new Error('Invalid registration activity');
        failures = 0;
        if (!stopped) setData(next);
      } catch {
        failures += 1;
        if (!stopped) setData(null);
      } finally {
        clearTimeout(timeout);
        request = undefined;
        if (!stopped && document.visibilityState === 'visible') {
          timer = setTimeout(() => { void refresh(); }, Math.min(60_000 * 2 ** failures, 300_000));
        }
      }
    }

    function onVisibility() {
      if (document.visibilityState === 'visible') void refresh();
      else clearTimeout(timer);
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    window.addEventListener('online', onVisibility);
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
      window.removeEventListener('online', onVisibility);
    };
  }, []);

  const dateTime = (value: string) => format.dateTime(new Date(value), 'short');
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('recentBusinessesTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {data ? (
          <>
            <p className="text-xs text-neutral-500"><bdi>{dateTime(data.since)}</bdi> – <bdi>{dateTime(data.until)}</bdi></p>
            <p role="status" className="my-2 text-lg font-semibold tabular-nums">
              {cc('businesses')}: {format.number(data.total)}
            </p>
            <ul className="divide-y divide-neutral-100">
              {data.businesses.map((business) => (
                <li key={business.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/platform/businesses/${business.id}`} className="text-sm font-medium text-brand-700 underline underline-offset-4">{business.name}</Link>
                  <time dateTime={business.createdAt} className="text-xs text-neutral-500">{dateTime(business.createdAt)}</time>
                </li>
              ))}
            </ul>
            {data.total > data.businesses.length && (
              <Link href="/platform/businesses" className="text-sm text-brand-700 underline underline-offset-4">{format.number(data.businesses.length)} / {format.number(data.total)} · {cc('businesses')}</Link>
            )}
          </>
        ) : <p role="status" className="text-sm text-neutral-600">{cc('unavailable')}</p>}
      </CardContent>
    </Card>
  );
}
