'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';

interface CompactCopyLinkProps {
  /** The complete authoritative URL: always what is copied, never the truncated display. */
  url: string;
  label: string;
  copyLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
}

/** QR-UX-01: one line (ellipsis, no wrapping, no horizontal page overflow) plus a Copy button. The URL is always left-to-right, including in RTL pages. */
export function CompactCopyLink({ url, label, copyLabel, copiedLabel, copyFailedLabel }: CompactCopyLinkProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = url;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        area.remove();
      } catch {
        ok = false;
      }
    }
    setState(ok ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2500);
  };

  return (
    <div className="w-full min-w-0">
      <p className="mb-1 text-xs font-medium text-neutral-600">{label}</p>
      <div className="flex w-full min-w-0 items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1">
        <span dir="ltr" className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-start text-xs text-neutral-700" data-testid="compact-link-text">
          {url}
        </span>
        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={copy} aria-label={`${copyLabel}: ${label}`}>
          {state === 'copied' ? copiedLabel : copyLabel}
        </Button>
      </div>
      <p role="status" aria-live="polite" className={state === 'failed' ? 'mt-1 text-xs text-danger' : 'sr-only'}>
        {state === 'copied' ? copiedLabel : state === 'failed' ? copyFailedLabel : ''}
      </p>
    </div>
  );
}
