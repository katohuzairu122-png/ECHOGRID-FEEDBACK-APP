/**
 * Pages that ask for the camera (staff and customer QR scanners). A document's Permissions-Policy is fixed when it loads, and
 * next.config.ts allows `camera=(self)` only on these routes, so a client-side (Next Link) transition INTO one of them
 * from any other page keeps that page's `camera=()` policy and the scanner reports "The camera could not be opened".
 * Navigation across the camera policy boundary must therefore be a full page load. Keep in step with next.config.ts
 * (pinned by next-config-headers.test.ts and camera-routes.test.ts).
 */
// '/loyalty/dashboard' only redirects to the community hub now; the customer scanner (ScanBusinessCard) renders on '/loyalty/dashboard/loyalties'.
// QR-SCAN-REPAIR-02: that page was missing here and in next.config.ts, so it carried the site-wide camera=() policy and the camera was refused before any prompt.
const CAMERA_EXACT = ['/dashboard/loyalty/scan', '/loyalty/dashboard', '/loyalty/dashboard/loyalties'];
const CAMERA_PREFIX = '/cashier';

function pathOf(href: string): string {
  const end = href.search(/[?#]/);
  return end === -1 ? href : href.slice(0, end);
}

export function isCameraPath(href: string): boolean {
  const path = pathOf(href);
  return CAMERA_EXACT.includes(path) || path === CAMERA_PREFIX || path.startsWith(`${CAMERA_PREFIX}/`);
}

/** Both entry and exit require a new document when the camera policy changes. */
export function crossesCameraBoundary(from: string, to: string): boolean {
  return isCameraPath(from) !== isCameraPath(to);
}

/** Business QR targets are validated by the caller before leaving the scanner document. */
export function navigateFromCamera(target: string): void {
  window.location.assign(target);
}
