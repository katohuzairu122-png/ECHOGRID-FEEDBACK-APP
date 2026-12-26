/** Surfaces where the "Report an issue" panel must never appear: sign-in and recovery pages, the cashier PWA and the kiosk (a report must never interrupt a transaction). */
const EXCLUDED_PREFIXES = ['/cashier', '/kiosk', '/login', '/loyalty/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/invite'] as const;
export const isReportPanelExcludedRoute = (pathname: string): boolean => EXCLUDED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * QUALITY-01 batch 6: public pages where a signed-out visitor may send an anonymous report. An allow-list, never the reverse: any other signed-out page shows
 * nothing, and the excluded routes above (sign-in, sign-up, recovery, cashier, kiosk) always win.
 */
const ANONYMOUS_ROUTES = ['/legal', '/terms', '/privacy', '/refunds', '/cookies', '/support', '/language-review', '/b'] as const;
export const isAnonymousReportRoute = (pathname: string): boolean =>
  !isReportPanelExcludedRoute(pathname) && (pathname === '/' || ANONYMOUS_ROUTES.some((p) => pathname === p || pathname.startsWith(`${p}/`)));

/** Window event the help menu dispatches to open the Report an issue panel (the panel is mounted once, in the root layout). */
export const OPEN_REPORT_EVENT = 'tentaship:open-report-issue';
