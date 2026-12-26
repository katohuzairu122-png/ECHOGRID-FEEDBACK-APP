import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from './middleware';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/lib/cookies';

const ORIGIN = 'https://app.test';

function request(pathname: string, { signedIn = false } = {}) {
  const req = new NextRequest(new URL(pathname, ORIGIN));
  if (signedIn) {
    req.cookies.set(ACCESS_TOKEN_COOKIE, 'an-access-token');
    req.cookies.set(REFRESH_TOKEN_COOKIE, 'a-refresh-token');
  }
  return req;
}

function redirectTarget(response: Awaited<ReturnType<typeof middleware>>): string | null {
  const location = response.headers.get('location');
  return location ? new URL(location).pathname : null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('middleware — public landing information', () => {
  it.each([
    '/support',
    '/language-review',
    '/privacy',
    '/terms',
    '/refunds',
    '/cookies',
    '/legal',
    '/legal/terms-of-service',
    '/legal/privacy-policy/history',
    '/landing/cafe-hero.webp',
    '/landing/industries.webp',
    '/landing/photo-cafe.webp',
    '/landing/photo-retail.webp',
    '/landing/photo-fitness.webp',
    '/landing/photo-hotel.webp',
    '/landing/photo-salon.webp',
    '/landing/photo-clinic.webp',
    '/landing/photo-counter.webp',
  ])('serves the exact public path %s without a staff session', async (path) => {
    expect(redirectTarget(await middleware(request(path)))).toBeNull();
  });
  it.each([
    '/landing/private',
    '/support/private',
    '/language-review/admin',
    '/privacy-admin',
    '/dashboard/billing',
    '/platform',
  ])('does not widen public access to %s', async (path) => {
    expect(redirectTarget(await middleware(request(path)))).toBe('/login');
  });
});

describe('middleware — public business profile (A11)', () => {
  it('serves /b/<handle> to a signed-out visitor, and does not make other /b... paths public', async () => {
    expect(redirectTarget(await middleware(request('/b/AbCdEfGhIjKlMnOpQrStUv')))).toBeNull();
    expect(redirectTarget(await middleware(request('/billing')))).toBe('/login');
  });
});

describe('middleware — staff invitation acceptance (MASTER-01)', () => {
  it('serves the accept page to a signed-out invitee and keeps the platform workspace private', async () => {
    expect(redirectTarget(await middleware(request('/platform/staff/accept')))).toBeNull();
    expect(redirectTarget(await middleware(request('/staff-invitation')))).toBeNull();
    expect(redirectTarget(await middleware(request('/appeal-access')))).toBeNull();
    expect(redirectTarget(await middleware(request('/platform/staff/accept/extra')))).toBe('/login');
    expect(redirectTarget(await middleware(request('/platform')))).toBe('/login');
  });
});

describe('middleware — public business directory (BP-02)', () => {
  it('serves /businesses to a signed-out visitor but keeps the business dashboard private', async () => {
    expect(redirectTarget(await middleware(request('/businesses')))).toBeNull();
    expect(redirectTarget(await middleware(request('/businesses?q=cafe&country=GB')))).toBeNull();
    expect(redirectTarget(await middleware(request('/dashboard/profile/public')))).toBe('/login');
  });
});

describe('middleware — account recovery paths', () => {
  it.each([
    '/forgot-password',
    '/reset-password',
    '/account/recovery',
    '/account/recovery/email',
    '/account/recovery/cancel',
  ])('serves %s to a signed-out visitor instead of redirecting to /login', async (path) => {
    expect(redirectTarget(await middleware(request(path)))).toBeNull();
  });

  it('serves /reset-password with its token query string', async () => {
    const req = new NextRequest(new URL('/reset-password?token=abc123', ORIGIN));
    expect(redirectTarget(await middleware(req))).toBeNull();
  });

  it.each([
    '/forgot-password',
    '/reset-password',
    '/account/recovery',
    '/account/recovery/email',
    '/account/recovery/cancel',
  ])('does not bounce a signed-in user away from %s', async (path) => {
    expect(redirectTarget(await middleware(request(path, { signedIn: true })))).toBeNull();
  });

  it('still bounces a signed-in user away from /login', async () => {
    expect(redirectTarget(await middleware(request('/login', { signedIn: true })))).toBe(
      '/dashboard',
    );
  });

  it('allows /login when only a refresh cookie remains, preventing a redirect loop', async () => {
    const req = request('/login');
    req.cookies.set(REFRESH_TOKEN_COOKIE, 'a-refresh-token');

    expect(redirectTarget(await middleware(req))).toBeNull();
  });

  it('still gates a protected route for a signed-out visitor', async () => {
    expect(redirectTarget(await middleware(request('/dashboard')))).toBe('/login');
  });
});

describe('middleware — protected session refresh', () => {
  it('rotates a refresh-only session and repeats the protected request with fresh cookies', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          success: true,
          data: { accessToken: 'fresh-access-token', refreshToken: 'fresh-refresh-token' },
        }),
      ),
    );
    const req = request('/dashboard?tab=analytics');
    req.cookies.set(REFRESH_TOKEN_COOKIE, 'old-refresh-token');

    const response = await middleware(req);

    expect(response.headers.get('location')).toBe('https://app.test/dashboard?tab=analytics');
    expect(response.cookies.get(ACCESS_TOKEN_COOKIE)?.value).toBe('fresh-access-token');
    expect(response.cookies.get(REFRESH_TOKEN_COOKIE)?.value).toBe('fresh-refresh-token');
  });

  it('clears an invalid refresh-only session and redirects to login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            success: false,
            error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid.' },
          },
          { status: 401 },
        ),
      ),
    );
    const req = request('/dashboard');
    req.cookies.set(REFRESH_TOKEN_COOKIE, 'invalid-refresh-token');

    const response = await middleware(req);

    expect(redirectTarget(response)).toBe('/login');
    expect(response.cookies.get(REFRESH_TOKEN_COOKIE)?.value).toBe('');
  });
});

describe('middleware — cashier app (CASHIER-PWA-01 C4)', () => {
  it.each([
    '/cashier',
    '/cashier/login',
    '/cashier/redeem',
    '/cashier/manifest.webmanifest',
    '/cashier/session/refresh',
  ])(
    'does not gate %s on the staff session (the cashier layout enforces its own session)',
    async (path) => {
      expect(redirectTarget(await middleware(request(path)))).toBeNull();
    },
  );

  it('a staff session does not change that, and the staff-only dashboard stays gated', async () => {
    expect(redirectTarget(await middleware(request('/cashier', { signedIn: true })))).toBeNull();
    expect(redirectTarget(await middleware(request('/dashboard')))).toBe('/login');
  });
});

describe('middleware — customer QR deep-link continuity', () => {
  it('keeps the direct QR destination for a signed-out customer', async () => {
    const response = await middleware(request('/loyalty/dashboard/qr?ref=synthetic'));
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/loyalty/login');
    expect(location.searchParams.get('next')).toBe('/loyalty/dashboard/qr?ref=synthetic');
  });

  it('never treats staff cookies as a customer identity', async () => {
    const response = await middleware(request('/loyalty/dashboard/qr', { signedIn: true }));
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/loyalty/login');
    expect(location.searchParams.get('next')).toBe('/loyalty/dashboard/qr');
  });

  it('leaves customer-session authorization to the existing dashboard layout', async () => {
    const req = request('/loyalty/dashboard/qr');
    req.cookies.set('ff_customer_token', 'header.payload.signature');
    expect(redirectTarget(await middleware(req))).toBeNull();
    const rotating = request('/loyalty/dashboard/qr');
    rotating.cookies.set('__Host-ff_customer_refresh', 'refresh-present');
    expect(redirectTarget(await middleware(rotating))).toBeNull();
  });

  it('rejects a malformed customer credential before rendering a protected page', async () => {
    const req = request('/loyalty/dashboard/community');
    req.cookies.set('ff_customer_token', 'not-a-real-token');
    const response = await middleware(req);
    expect(redirectTarget(response)).toBe('/loyalty/login');
    expect(new URL(response.headers.get('location')!).searchParams.get('next')).toBe('/loyalty/dashboard/community');
  });

  it('bounds oversized customer deep-link return values before login', async () => {
    const response = await middleware(request('/loyalty/dashboard/qr?ref=' + 'x'.repeat(2400)));
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/loyalty/login');
    expect(location.searchParams.get('next')).toBe('/loyalty/dashboard');
  });

  it('does not change anonymous login, signup, or feedback access', async () => {
    for (const path of ['/loyalty/login', '/loyalty/signup', '/feedback']) {
      expect(redirectTarget(await middleware(request(path)))).toBeNull();
    }
  });
});

describe('middleware — STG-REPAIR-01 business email verification link', () => {
  it('serves /verify-email to a signed-out visitor (the emailed link carries no session)', async () => {
    const response = await middleware(request('/verify-email?token=abc&next=%2Fdashboard'));
    expect(redirectTarget(response)).toBeNull();
  });

  it('does not bounce a signed-in visitor away from /verify-email', async () => {
    const response = await middleware(request('/verify-email?token=abc', { signedIn: true }));
    expect(redirectTarget(response)).toBeNull();
  });

  it('still redirects an unrelated protected path when signed out', async () => {
    const response = await middleware(request('/dashboard'));
    expect(redirectTarget(response)).toBe('/login');
  });
});
