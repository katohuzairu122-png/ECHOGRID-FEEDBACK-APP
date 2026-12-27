'use client';

import { useEffect } from 'react';

/** Asks the browser to confirm before the page is left while `active` (unsaved edits). Same behaviour the survey wizard had inline. */
export function useLeaveGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
