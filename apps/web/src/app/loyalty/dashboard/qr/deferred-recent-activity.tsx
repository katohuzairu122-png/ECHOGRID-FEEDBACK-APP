'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';

/**
 * PERF-01: Recent Activity is secondary to the customer QR. Avoid downloading
 * its client bundle or starting the polling window before the customer reaches
 * the activity section. Fallback to immediate loading without IntersectionObserver.
 */
const RecentActivityPanel = lazy(() =>
  import('./recent-activity').then((module) => ({ default: module.RecentActivityPanel })),
);

export function DeferredRecentActivity() {
  const target = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (visible) return;
    const element = target.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={target} className="min-h-40" data-testid="deferred-recent-activity">
      {visible ? (
        <Suspense fallback={<div className="min-h-40" aria-hidden="true" />}>
          <RecentActivityPanel />
        </Suspense>
      ) : null}
    </div>
  );
}
