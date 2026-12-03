'use client';

import { useEffect } from 'react';

/**
 * Registers public/sw.js on mount -- the one bit of PWA install plumbing
 * that has to run client-side. Mounted once in the root layout so it
 * applies to every route, not just the ones a user is likely to install
 * from. Silently no-ops in browsers without Service Worker support rather
 * than throwing.
 */
export function PwaServiceWorkerRegistration() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    let registration: ServiceWorkerRegistration | undefined;
    // updateViaCache:'none' makes the browser re-check the worker script itself instead of trusting an HTTP-cached copy.
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registered) => {
        registration = registered;
      })
      .catch(() => {
        // Installability is a nice-to-have, not a page-blocking requirement --
        // a registration failure (e.g. an unsupported browser quirk) should
        // never surface to the user.
      });
    // CX-16: an installed app can stay open or suspended for days. Check for a new version whenever it comes back to the
    // foreground so users never need to uninstall and reinstall to pick up an update. The worker caches no private data.
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration?.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', checkForUpdate);
    return () => document.removeEventListener('visibilitychange', checkForUpdate);
  }, []);

  return null;
}
