import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { deriveAppVersion } from './src/lib/app-version';

// LP-VISUAL-01: `next dev` needs script evaluation (React debug stacks, HMR) and a websocket. The strict policy blocked both, which surfaced
// as the Next.js dev issue indicator (a Content-Security-Policy "unsafe-eval" violation). Relaxed ONLY outside production; the
// production policy string is unchanged.
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const DEV_ONLY_EVAL = IS_PRODUCTION ? '' : " 'unsafe-eval'";
const DEV_ONLY_WS = IS_PRODUCTION ? '' : ' ws://localhost:* ws://127.0.0.1:*';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // GLOBAL-UX-02A: the dev-only floating indicator must not appear in acceptance screenshots. No effect on production builds.
  devIndicators: false,
  // CL-01: stamped at build time from the commit being built (see src/lib/app-version.ts); read by the quality-report actions.
  env: { APP_VERSION: deriveAppVersion(process.env) },
  // @echo-grid-feedback/shared-types ships raw .ts source (no build step -- see
  // its package.json), and Next.js doesn't transpile node_modules/symlinked
  // workspace packages by default. First needed now that apps/web actually
  // imports from it (Branch Mgmt Block 4's BusinessDto).
  transpilePackages: ['@echo-grid-feedback/shared-types'],
  // MASTER-01: the staff invitation link is /platform/staff/accept#token=... Every page under /platform sits behind the platform layout, which
  // refuses accounts that have no platform role yet (exactly the invitee), so the public path is served by a page outside it.
  async rewrites() {
    return [{ source: '/platform/staff/accept', destination: '/staff-invitation' }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'${DEV_ONLY_EVAL}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'${DEV_ONLY_WS}`,
          },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      // CX-16: the service worker script must never be served from a CDN or HTTP cache, or installed apps would keep an
      // outdated worker (and its old offline page) after a release.
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      // The staff and customer QR scanners share components/qr-camera-scanner.tsx. The site-wide policy above
      // denies the camera everywhere, which made "Scan" fail with "The camera could not be opened" on a phone
      // (found by CASHIER-PWA-DEPLOY-01 device verification). These routes alone allow THIS origin's own pages to
      // ask for the camera (the browser still prompts); embedded third-party frames stay denied (and framing is
      // already forbidden), microphone and geolocation stay denied. A later matching header overrides an earlier one.
      {
        source: '/cashier/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
      {
        source: '/loyalty/dashboard',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
      {
        source: '/loyalty/dashboard/loyalties',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
      {
        source: '/dashboard/loyalty/scan',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

// i18n & Multi-Currency Block 2 -- this app has no [locale] URL segment
// (locale is business-configured, not chosen via the URL), so next-intl is
// wired in its "without i18n routing" mode. The plugin's only job in that
// mode is pointing the bundler at i18n/request.ts so it can be resolved on
// the server; see that file for how locale is actually determined.
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

export default withNextIntl(nextConfig);
