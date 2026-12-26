import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/lib/cookies';
import { PATH_HEADER } from '@/i18n/client-namespaces';
import { CUSTOMER_TOKEN_COOKIE } from '@/lib/customer-cookies';
import { safeInternalPath } from '@/lib/safe-redirect';

const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:8787';
const ACCESS_TOKEN_MAX_AGE = 15 * 60;
const REFRESH_TOKEN_MAX_AGE = 30 * 24 * 60 * 60;

interface RefreshEnvelope {
  success: boolean;
  data?: { accessToken: string; refreshToken: string };
}

// Staff sign-in pages: redirect AWAY to /dashboard if a staff refresh token
// is already present, same as before.
const STAFF_AUTH_PATHS = ['/login', '/signup'];
// Password and account recovery pages are public, like sign-in. A locked-out
// customer may have no usable session, and a reset link must remain reachable.
//
// Deliberately NOT part of STAFF_AUTH_PATHS despite sitting next to it: that
// list also drives the "already signed in -> bounce to /dashboard" rule
// below, which is wrong here. Someone resetting *because they think their
// password is compromised* is very often still signed in on the device
// reading the email; bouncing them to the dashboard would leave them unable
// to finish the one thing they came to do.
// STG-REPAIR-01: /verify-email is the target of the business verification email. The recipient has no session yet (they are verifying the address they
// registered with), so it must be reachable signed out; it used to redirect to /login, so the emailed link could never be completed.
const RECOVERY_PATHS = ['/forgot-password', '/reset-password', '/account/recovery', '/verify-email'];
// Everything with its own, separate auth story -- never gated on the staff
// refresh-token cookie at all. /feedback (anonymous QR feedback) and
// /loyalty (anonymous QR check-in + SMS-OTP customer identity, a completely
// different principal from staff) both belong here. Fixed alongside the
// Loyalty module's customer-facing UI (Block 5) -- /feedback was previously
// NOT in this list, which meant this middleware's matcher (below) actually
// forced every anonymous customer hitting a QR code to /login, since it has
// no staff refresh token. That bug had gone unnoticed because the QR
// Engagement E2E suite runs against the API/pages directly, not through
// this middleware.
// Next.js file-convention metadata/asset routes (Echo Grid brand
// implementation, Phase 4) -- these are fetched anonymously by browsers
// (favicon/manifest, before any session exists) and by crawlers/social
// scrapers (robots.txt, sitemap.xml, OG/Twitter images), never carrying the
// staff refresh-token cookie. Without this, every one of them 307-redirected
// to /login instead of serving the actual asset -- caught by hitting them
// directly against the local dev server during Phase 9 verification.
const METADATA_ASSET_PATHS = [
  '/icon',
  '/brand/tentaship-mark.svg',
  '/apple-icon',
  '/opengraph-image',
  '/twitter-image',
  '/manifest.webmanifest',
  '/robots.txt',
  '/sitemap.xml',
  // PWA install assets (manifest icons, service worker, its offline
  // fallback) -- same class of anonymous-fetch-before-any-session request
  // as everything else in this list, so the same bug applies: a browser
  // installing the app, or the service worker registering itself, carries
  // no refresh-token cookie either.
  '/pwa-icon-192',
  '/pwa-icon-512',
  '/sw.js',
  '/offline.html',
];
// CASHIER-PWA-01 C4: the cashier app has its own sign-in and its own session cookies (never the staff cookies this
// middleware checks), so it is not gated on the staff refresh token. Its layout enforces the cashier session itself.
const CASHIER_APP_PATH = '/cashier';
const PUBLIC_PATHS = [
  CASHIER_APP_PATH,
  '/feedback',
  '/loyalty',
  '/invite',
  // A11: a business's public profile page (/b/<handle>) is for anonymous visitors. The trailing slash keeps this from matching other /b... paths.
  '/b/',
  // BP-02: the public business directory is for anonymous visitors (it reads only the anonymous public directory API).
  '/businesses',
  // CCP-FINAL-04: the kiosk terminal screen authenticates with its own terminal credential, not a staff session.
  '/kiosk',
  ...STAFF_AUTH_PATHS,
  ...RECOVERY_PATHS,
  ...METADATA_ASSET_PATHS,
];
// The root route is the public landing page as of the Echo Grid rebrand
// (previously an unconditional redirect to /dashboard, which is why this
// wasn't needed before). Checked by EXACT match below, never added to
// PUBLIC_PATHS itself -- every entry there is prefix-matched
// (`startsWith`), and '/' is a prefix of literally every pathname, which
// would make the whole app public. page.tsx already redirects an
// authenticated visitor from '/' to '/dashboard' on its own (the same
// "every protected route re-verifies its own session" pattern this app
// uses everywhere else, not just an artifact of NEXT_PRIVATE_MINIMAL_MODE
// currently skipping this file in production -- see wrangler.toml), so
// this only needs to stop middleware force-redirecting a signed-out
// visitor away from it.
const ROOT_PATH = '/';

// MASTER-01: the emailed staff invitation link. The invitee has no platform role (and may have no session) yet; the page itself handles sign-in and
// accepts only through the authenticated API call, so the path is public, matched exactly (never as a /platform prefix).
const STAFF_INVITATION_PATHS = new Set(['/platform/staff/accept', '/staff-invitation']);

// MASTER-03E: restricted appeals access for suspended and banned customers (exact path; it has its own appeal-only credential).
const APPEAL_ACCESS_PATHS = new Set(['/appeal-access']);

// Exact public information/asset paths: never make all /landing or all '/' public.
const PUBLIC_INFORMATION_PATHS = new Set([
  '/support',
  '/support/account-access',
  // Public language review: a signed-out visitor may suggest a correction to a translated string (anonymous report, no identity).
  '/language-review',
  '/privacy',
  '/terms',
  '/refunds',
  '/cookies',
  '/landing/cafe-hero.webp',
  '/landing/industries.webp',
  '/landing/photo-cafe.webp',
  '/landing/photo-retail.webp',
  '/landing/photo-fitness.webp',
  '/landing/photo-hotel.webp',
  '/landing/photo-salon.webp',
  '/landing/photo-clinic.webp',
  '/landing/photo-counter.webp',
]);

/**
 * Gates protected pages using the refresh-token cookie. When the short-lived
 * access cookie has expired, rotation happens here instead of inside a Server
 * Component: Next.js permits middleware responses to write cookies, but
 * forbids cookie mutation during rendering. A successful rotation redirects
 * once to the original URL so the repeated request carries the fresh pair.
 */
export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublicPath =
    pathname === ROOT_PATH ||
    STAFF_INVITATION_PATHS.has(pathname) ||
    APPEAL_ACCESS_PATHS.has(pathname) ||
    PUBLIC_INFORMATION_PATHS.has(pathname) ||
    // LEGAL-CENTER-01B: the public Legal Center (exactly /legal and /legal/...), never a bare prefix such as /legalfoo.
    pathname === '/legal' ||
    pathname.startsWith('/legal/') ||
    PUBLIC_PATHS.some((path) => pathname.startsWith(path));
  // Preserve direct customer dashboard deep links for signed-out visitors.
  // This is only a cookie-presence preflight, NOT a substitute for the
  // authenticated dashboard layout's server-side session check.
  // Staff cookies must never establish a customer session.
  // Reject structurally impossible access credentials before rendering. This is
  // not authentication: well-shaped tokens still require API verification.
  const access = request.cookies.has('__Host-ff_customer_access')
    ? request.cookies.get('__Host-ff_customer_access')?.value
    : request.cookies.get(CUSTOMER_TOKEN_COOKIE)?.value;
  const hasRefresh = request.cookies.has('__Host-ff_customer_refresh');
  const plausibleAccess = typeof access === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(access);
  if (
    (pathname === '/loyalty/dashboard' || pathname.startsWith('/loyalty/dashboard/')) &&
    !plausibleAccess &&
    !hasRefresh
  ) {
    const original = pathname + request.nextUrl.search;
    const next = safeInternalPath(original, '/loyalty/dashboard');
    const login = new URL('/loyalty/login', request.url);
    login.searchParams.set('next', next);
    return NextResponse.redirect(login);
  }
  const isStaffAuthPath = STAFF_AUTH_PATHS.some((path) => pathname.startsWith(path));
  const hasAccessToken = request.cookies.has(ACCESS_TOKEN_COOKIE);
  const hasRefreshToken = request.cookies.has(REFRESH_TOKEN_COOKIE);

  if (!isPublicPath && !hasRefreshToken) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  if (!isPublicPath && !hasAccessToken && hasRefreshToken) {
    return refreshProtectedSession(request);
  }
  // Only bounce away from login when the immediately usable cookie pair is
  // present. A refresh-only cookie is the normal state after the 15-minute
  // access cookie expires; redirecting it to a dashboard request that may
  // reject the stale refresh token creates /dashboard <-> /login loops.
  if (isStaffAuthPath && hasAccessToken && hasRefreshToken) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }
  // PERF-01: let the root layout trim the client translation payload on the public entry pages (overwrites any client-sent value).
  const forwarded = new Headers(request.headers);
  forwarded.set(PATH_HEADER, pathname);
  return NextResponse.next({ request: { headers: forwarded } });
}

async function refreshProtectedSession(request: NextRequest): Promise<NextResponse> {
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
  if (!refreshToken) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  try {
    const apiResponse = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const body = (await apiResponse.json().catch(() => null)) as RefreshEnvelope | null;

    if (apiResponse.ok && body?.success && body.data) {
      const response = NextResponse.redirect(request.nextUrl);
      const secure = request.nextUrl.protocol === 'https:';
      response.cookies.set(ACCESS_TOKEN_COOKIE, body.data.accessToken, {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: ACCESS_TOKEN_MAX_AGE,
      });
      response.cookies.set(REFRESH_TOKEN_COOKIE, body.data.refreshToken, {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: REFRESH_TOKEN_MAX_AGE,
      });
      return response;
    }
  } catch {
    // Network failures and invalid refresh responses both end in a clean
    // login redirect rather than a render-time exception or redirect loop.
  }

  const response = NextResponse.redirect(new URL('/login', request.url));
  response.cookies.delete(ACCESS_TOKEN_COOKIE);
  response.cookies.delete(REFRESH_TOKEN_COOKIE);
  return response;
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
