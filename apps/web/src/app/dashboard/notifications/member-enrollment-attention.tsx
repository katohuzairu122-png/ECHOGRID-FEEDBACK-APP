'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { parseMemberEnrollmentAttention, type MemberEnrollmentAttention as MemberEnrollmentAttentionData } from '@/lib/member-enrollment-attention';
import { welcomeConversation } from './welcome-conversation';
import { WelcomeGiftForm } from './welcome-gift-form';

export function MemberEnrollmentAttention({ businessId, compact = false }: { businessId: string; compact?: boolean }) {
  const path = usePathname();
  if (compact && path === '/dashboard/notifications') return null;
  return <MemberEnrollmentFeed key={businessId} businessId={businessId} compact={compact} />;
}

function MemberEnrollmentFeed({ businessId, compact }: { businessId: string; compact: boolean }) {
  const t = useTranslations('dashboard');
  const n = useTranslations('notifications.staff');
  const m = useTranslations('messaging.staff');
  const format = useFormatter();
  const [state, setState] = useState<{ data: MemberEnrollmentAttentionData | null; denied: boolean }>({ data: null, denied: false });

  useEffect(() => {
    let stopped = false;
    let denied = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;
    async function refresh() {
      if (stopped || denied || request || document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch('/api/membership-attention', { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          denied = true;
          if (!stopped) setState({ data: null, denied: true });
          return;
        }
        if (!response.ok) throw new Error('Membership activity unavailable');
        const data = parseMemberEnrollmentAttention(await response.json(), businessId);
        if (!data) throw new Error('Membership activity invalid');
        failures = 0;
        if (!stopped) setState({ data, denied: false });
      } catch {
        failures += 1;
        if (!stopped) setState({ data: null, denied: false });
      } finally {
        clearTimeout(timeout);
        request = undefined;
        if (!stopped && !denied && document.visibilityState === 'visible') {
          timer = setTimeout(() => { void refresh(); }, Math.min(60_000 * 2 ** failures, 300_000));
        }
      }
    }
    function visibility() {
      if (document.visibilityState === 'visible') void refresh();
      else clearTimeout(timer);
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', visibility);
    window.addEventListener('online', visibility);
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('online', visibility);
    };
  }, [businessId]);

  if (state.denied) return null;
  const label = t('closure.obligations.activeMemberships');
  const data = state.data;
  const dateTime = (value: string) => format.dateTime(new Date(value), 'short');
  if (compact) return data ? (
    <Link href="/dashboard/notifications#member-enrollment-attention" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-current/20 px-3 text-sm">
      {label} · <span role="status" className="tabular-nums">{format.number(data.total)}</span>
      <span className="sr-only">{dateTime(data.since)} – {dateTime(data.until)}</span>
    </Link>
  ) : null;

  return (
    <Card id="member-enrollment-attention">
      <CardHeader><CardTitle>{n('log.heading')} · {label}</CardTitle></CardHeader>
      <CardContent>
        {data ? (
          <>
            <p className="text-xs text-neutral-500"><bdi>{dateTime(data.since)}</bdi> – <bdi>{dateTime(data.until)}</bdi></p>
            <p role="status" className="my-2 font-semibold tabular-nums">{label}: {format.number(data.total)}</p>
            <ul className="divide-y divide-neutral-100">
              {data.members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div><p dir="auto" className="font-medium">{member.name ?? m('unnamedCustomer')}</p>
                    <time dateTime={member.occurredAt} className="text-xs text-neutral-500">{dateTime(member.occurredAt)}</time></div>
                  {member.giftPoints !== undefined && (data.canGift || member.giftPoints !== null) && (
                    <WelcomeGiftForm businessId={businessId} eventId={member.id} giftPoints={member.giftPoints} canGift={data.canGift === true} />
                  )}
                  {data.canMessage && <form action={welcomeConversation.bind(null, businessId, member.customerId)}>
                    <Button type="submit" size="sm">{m('startCta')}</Button>
                  </form>}
                </li>
              ))}
            </ul>
            {data.total > data.members.length && <p className="text-xs text-neutral-500">{format.number(data.members.length)} / {format.number(data.total)}</p>}
          </>
        ) : <p role="status" className="text-sm text-neutral-500">{t('overview.unavailable')}</p>}
      </CardContent>
    </Card>
  );
}
