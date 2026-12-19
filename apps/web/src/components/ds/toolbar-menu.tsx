'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * GLOBAL-UX-02 (OD-02 A): the ONE overflow menu of a compact toolbar. A 44 px icon trigger opens a panel holding the secondary controls (theme,
 * language, account, console switch). It closes on Escape and on an outside tap, returns focus to the trigger, and the panel is bounded to the
 * viewport so it can never overflow it. Presentation only: every control inside keeps its own authorization.
 */
export function ToolbarMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (event.type === 'keydown') {
        if ((event as KeyboardEvent).key !== 'Escape') return;
        el.open = false;
        el.querySelector('summary')?.focus();
      } else if (!el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, []);
  return (
    <details ref={ref} className="relative shrink-0" data-testid="toolbar-menu">
      <summary className="inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
        <span className="sr-only">{label}</span>
      </summary>
      <div className="absolute end-0 z-30 mt-2 flex max-h-[calc(100svh-72px)] w-64 max-w-[calc(100vw-24px)] flex-col gap-2 overflow-y-auto rounded-[var(--ds-radius)] border border-neutral-300 bg-white p-3 text-neutral-900 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100">
        {children}
      </div>
    </details>
  );
}
