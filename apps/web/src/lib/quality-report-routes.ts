/** Surfaces where the "Report an issue" panel must never appear: sign-in and recovery pages, the cashier PWA and the kiosk (a report must never interrupt a transaction). */
const EXCLUDED_PREFIXES = ['/cashier', '/kiosk', '/login', '/loyalty/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/invite'] as const;
export const isReportPanelExcludedRoute = (pathname: string): boolean => EXCLUDED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
