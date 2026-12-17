'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

const INTERVAL_MS = 60_000;
const MAX_BACKOFF_MS = 300_000;
const REQUEST_TIMEOUT_MS = 10_000;

/** Pending review workload (not unread messages). One poller in the console header; no background delivery or client-supplied authority. */
export function VerificationAttention({ label, unavailableLabel }: { label: string; unavailableLabel: string }) {
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    function schedule() {
      clearTimeout(timer);
      if (!stopped && document.visibilityState === 'visible') {
        timer = setTimeout(() => { void refresh(); }, Math.min(INTERVAL_MS * 2 ** failures, MAX_BACKOFF_MS));
      }
    }

    async function refresh() {
      if (stopped || request || document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch('/api/platform/verification-attention', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Verification workload unavailable');
        const data = (await response.json()) as { pending?: unknown };
        if (typeof data.pending !== 'number' || !Number.isSafeInteger(data.pending) || data.pending < 0) {
          throw new Error('Invalid verification count');
        }
        failures = 0;
        if (!stopped) setPending(data.pending);
      } catch {
        failures += 1;
        if (!stopped) setPending(null);
      } finally {
        clearTimeout(timeout);
        request = undefined;
        schedule();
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

  return (
    <Link href="/platform/business-verifications"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5"
      data-testid="verification-attention">
      <span>{label}</span>
      <span role="status" className="tabular-nums">
        {pending === null
          ? <span title={unavailableLabel} aria-label={unavailableLabel}>—</span>
          : <span className={pending > 0 ? 'rounded-full bg-brand-700 px-2 py-0.5 text-white' : ''}>{pending}</span>}
      </span>
    </Link>
  );
}
