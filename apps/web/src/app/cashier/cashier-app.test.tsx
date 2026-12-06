import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  host: 'cashier.echo-grid.uk' as string | null,
  refresh: vi.fn(),
  hasRefresh: vi.fn(),
  hasAccess: vi.fn(),
  ctx: vi.fn(),
  me: vi.fn(),
  refreshSession: vi.fn(),
  pathname: '/cashier',
  redirect: vi.fn((to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;replace;${to};307;` });
  }),
}));
vi.mock('next/headers', () => ({ headers: async () => ({ get: (k: string) => (k === 'host' ? m.host : null) }) }));
vi.mock('next/navigation', () => ({
  redirect: m.redirect,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => m.pathname,
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string, values?: { name?: string }) => values?.name ? `${k}: ${values.name}` : k }));
vi.mock('@/components/theme/theme-toggle', () => ({ ThemeToggle: () => <button aria-label="Appearance" /> }));
vi.mock('@/lib/cashier/session', () => ({
  getCashierRefreshToken: m.hasRefresh,
  getCashierAccessToken: m.hasAccess,
  getCashierContext: m.ctx,
}));
vi.mock('@/lib/cashier/auth-api', () => ({ cashierApiFetch: m.me, refreshCashierSession: m.refreshSession }));
// The switcher is a client component with its own tests; here only WHETHER the shell offers it, and with which branch, matters.
vi.mock('@/components/cashier/branch-switcher', () => ({
  BranchSwitcher: (p: { currentBranchId: string }) => <button data-testid="branch-switcher" data-current={p.currentBranchId} />,
}));

import { ApiError } from '@/lib/api-error';
import CashierLayout from './layout';
import { CashierShell as CashierAppLayout } from '@/components/cashier/cashier-shell';
import { GET as manifestGet } from './manifest.webmanifest/route';
import { GET as refreshGet, POST as refreshPost } from './session/refresh/route';
import { requestOrigin, safeNext } from '@/lib/cashier/refresh-guard';

const prod = (host: string | null, cashierHost: string | null = 'cashier.echo-grid.uk') => {
  m.host = host;
  vi.stubEnv('NODE_ENV', 'production');
  if (cashierHost === null) vi.stubEnv('CASHIER_HOST', '');
  else vi.stubEnv('CASHIER_HOST', cashierHost);
};
const redirected = async (p: Promise<unknown>) => p.then(() => null, (e: { digest?: string; message?: string }) => e.digest ?? e.message);

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.pathname = '/cashier';
  m.hasRefresh.mockResolvedValue('refresh');
  m.hasAccess.mockResolvedValue('access');
  m.ctx.mockResolvedValue({ businessId: 'b', businessName: 'Cafe', branchId: null, branchName: null, deviceLabel: null });
  m.me.mockResolvedValue({ fullName: 'Pat' });
});

describe('availability: cashier routes exist only on the cashier host in production', () => {
  it('serves on the cashier host', async () => {
    prod('cashier.echo-grid.uk');
    await expect(CashierLayout({ children: null })).resolves.toBeTruthy();
    expect((await manifestGet()).status).toBe(200);
  });

  it.each([['echo-grid.uk'], ['echo-grid-feedback-web.example.workers.dev']])('is a 404 on %s', async (host) => {
    prod(host);
    await expect(CashierLayout({ children: null })).rejects.toThrow('NEXT_NOT_FOUND');
    expect((await manifestGet()).status).toBe(404);
    expect((await refreshGet(new NextRequest(`https://${host}/cashier/session/refresh`))).status).toBe(404);
  });

  it('is a 404 everywhere in production when CASHIER_HOST is unset (nothing deployed)', async () => {
    prod('cashier.echo-grid.uk', null);
    await expect(CashierLayout({ children: null })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('manifest', () => {
  it('is an installable, cashier-scoped app identity', async () => {
    prod('cashier.echo-grid.uk');
    const manifest = await (await manifestGet()).json();
    expect(manifest).toMatchObject({ name: 'Tentaship Cashier', display: 'standalone', start_url: '/cashier/', scope: '/cashier/', id: '/cashier' });
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  });
});

describe('session gate', () => {
  it('no refresh cookie: sign in', async () => {
    m.hasRefresh.mockResolvedValue(undefined);
    expect(await redirected(CashierAppLayout({ children: null }))).toContain('/cashier/login');
  });

  it('lapsed access token: the refresh handler decides', async () => {
    m.hasAccess.mockResolvedValue(undefined);
    expect(await redirected(CashierAppLayout({ children: null }))).toContain('/cashier/session/refresh');
  });

  it('a token the API rejects (revoked session) goes to the refresh handler, which cannot revive it', async () => {
    m.me.mockRejectedValue(new ApiError('no', 401, 'UNAUTHENTICATED'));
    expect(await redirected(CashierAppLayout({ children: null }))).toContain('/cashier/session/refresh');
  });

  it('an unreachable API does not lock the cashier out of the screen', async () => {
    m.me.mockRejectedValue(new Error('network'));
    await expect(CashierAppLayout({ children: null })).resolves.toBeTruthy();
  });

  it('a missing context cookie goes to the refresh handler (which re-issues it), never to a sign-in loop', async () => {
    m.ctx.mockResolvedValue(null);
    expect(await redirected(CashierAppLayout({ children: null }))).toContain('/cashier/session/refresh');
  });
});

describe('refresh route (SEC-CASHIER-R1 F3)', () => {
  const URL_ = 'https://cashier.echo-grid.uk/cashier/session/refresh';
  const get = (next?: string, headers: Record<string, string> = {}) =>
    refreshGet(new NextRequest(`${URL_}${next ? `?next=${encodeURIComponent(next)}` : ''}`, { headers }));
  const post = (headers: Record<string, string> = {}, next?: string) => {
    const body = new URLSearchParams();
    if (next !== undefined) body.set('next', next);
    return refreshPost(new NextRequest(URL_, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: body.toString(),
    }));
  };
  const same = { origin: 'https://cashier.echo-grid.uk' };

  beforeEach(() => prod('cashier.echo-grid.uk'));

  it('GET never rotates a token and never redirects: it is a hand-off page', async () => {
    for (const site of ['same-origin', 'same-site', 'cross-site', 'none', undefined]) {
      const res = await get(undefined, site ? { 'sec-fetch-site': site } : {});
      expect(res.status, String(site)).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('cache-control')).toBe('no-store');
      const html = await res.text();
      expect(html).toContain('method="post"');
      expect(html).toContain('action="/cashier/session/refresh"');
    }
    expect(m.refreshSession).not.toHaveBeenCalled();
  });

  it('submits itself only for a navigation the user started here; from another site (or with no header) a tap is required', async () => {
    for (const site of ['same-origin', 'none']) {
      const html = await (await get(undefined, { 'sec-fetch-site': site })).text();
      expect(html, site).toContain("getElementById('refresh').submit()");
    }
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, {}]) {
      const html = await (await get(undefined, headers)).text();
      expect(html, JSON.stringify(headers)).not.toContain('.submit()');
      expect(html, JSON.stringify(headers)).toContain('Continue to the cashier app'); // an explicit user gesture
    }
  });

  it('a second consecutive hand-off after a successful rotation ends at the sign-in (no lap)', async () => {
    const res = await refreshGet(new NextRequest(URL_, { headers: { cookie: 'ff_cashier_hop=1', 'sec-fetch-site': 'same-origin' } }));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier/login?reason=session');
    expect(m.refreshSession).not.toHaveBeenCalled();
    m.refreshSession.mockResolvedValue(true);
    const ok = await post(same, '/cashier/redeem');
    expect(ok.headers.get('set-cookie')).toMatch(/ff_cashier_hop=1;.*Max-Age=20/i);
  });

  it('the hand-off page carries only a validated next path, escaped', async () => {
    expect(await (await get('/cashier/redeem')).text()).toContain('value="/cashier/redeem"');
    expect(await (await get('/cashier/redeem?tab=2')).text()).toContain('value="/cashier/redeem?tab=2"');
    for (const bad of ['https://evil.example/x', '//evil.example', '/dashboard', '/cashier/session/refresh', '/cashier/login', '/cashier\\evil', '"><script>x</script>'])
      expect(await (await get(bad)).text(), bad).toContain('value="/cashier"');
  });

  it('path normalisation cannot turn an /cashier prefix into another destination', async () => {
    for (const bad of [
      '/cashier/../dashboard/settings',
      '/cashier/%2e%2e/dashboard',
      '/cashier/x/../login',
      '/cashier/./session/refresh',
      '/cashier/\tsession/refresh',
      '/cashier/session/../session/refresh',
      '/cashier/..//evil.example/x',
      '/cashier//session/refresh',
      '/cashier//login',
      '/cashier/login',
      '/cashier/loginx',
    ])
      expect(safeNext(bad), JSON.stringify(bad)).toBe('/cashier');
    expect(safeNext('/cashier/redeem')).toBe('/cashier/redeem');
    expect(safeNext('/cashier')).toBe('/cashier');
    expect(safeNext(null)).toBe('/cashier');
    expect(safeNext('')).toBe('/cashier');
  });

  it('request origin: a garbage protocol cannot throw, and a configured CASHIER_APP_URL decides for its own host', () => {
    const req = (headers: Record<string, string>) => new NextRequest('http://localhost:3000/x', { headers });
    expect(requestOrigin(req({ host: 'cashier.echo-grid.uk', 'x-forwarded-proto': 'a b' }))).toBe('http://cashier.echo-grid.uk');
    expect(requestOrigin(req({ host: 'cashier.echo-grid.uk', 'x-forwarded-proto': 'https' }))).toBe('https://cashier.echo-grid.uk');
    vi.stubEnv('CASHIER_APP_URL', 'https://cashier.echo-grid.uk');
    expect(requestOrigin(req({ host: 'cashier.echo-grid.uk', 'x-forwarded-proto': 'http' }))).toBe('https://cashier.echo-grid.uk');
    expect(requestOrigin(req({ host: 'other.example', 'x-forwarded-proto': 'https' }))).toBe('https://other.example');
  });

  it('POST from the same origin rotates once and returns into the app', async () => {
    m.refreshSession.mockResolvedValue(true);
    const res = await post(same, '/cashier/redeem');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier/redeem');
    expect(m.refreshSession).toHaveBeenCalledOnce();
    for (const bad of ['https://evil.example/x', '//evil.example', '/dashboard', '/cashier/session/refresh'])
      expect((await post(same, bad)).headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier');
  });

  it('accepts Sec-Fetch-Site same-origin when no Origin header is sent', async () => {
    m.refreshSession.mockResolvedValue(true);
    expect((await post({ 'sec-fetch-site': 'same-origin' })).headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier');
    expect(m.refreshSession).toHaveBeenCalledOnce();
  });

  it('a cross-site POST is refused without touching the session, and ends at the stable sign-in', async () => {
    for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, {}]) {
      const res = await post(headers);
      expect(res.status, JSON.stringify(headers)).toBe(303);
      expect(res.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier/login?reason=session');
    }
    expect(m.refreshSession).not.toHaveBeenCalled();
  });

  it('every failure (revoked, expired, transient) ends at the sign-in that never redirects back', async () => {
    m.refreshSession.mockResolvedValue(false);
    const res = await post(same, '/cashier/redeem');
    expect(res.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier/login?reason=session');
    expect(res.headers.get('location')).not.toContain('/session/refresh');
  });

  it('uses the Host the browser sent, not the server bind address, for redirects and the same-origin check', async () => {
    m.refreshSession.mockResolvedValue(true);
    const req = (headers: Record<string, string>) => {
      const body = new FormData();
      body.set('next', '/cashier');
      return refreshPost(new NextRequest('http://localhost:3000/cashier/session/refresh', { method: 'POST', headers, body }));
    };
    const ok = await req({ host: 'cashier.echo-grid.uk', 'x-forwarded-proto': 'https', origin: 'https://cashier.echo-grid.uk' });
    expect(ok.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier');
    m.refreshSession.mockClear();
    const forged = await req({ host: 'cashier.echo-grid.uk', 'x-forwarded-proto': 'https', origin: 'https://evil.example' });
    expect(forged.headers.get('location')).toBe('https://cashier.echo-grid.uk/cashier/login?reason=session');
    expect(m.refreshSession).not.toHaveBeenCalled();
  });

  it('is a 404 off the cashier host, for both methods', async () => {
    prod('echo-grid.uk');
    expect((await get()).status).toBe(404);
    expect((await post(same)).status).toBe(404);
    expect(m.refreshSession).not.toHaveBeenCalled();
  });
});

describe('CASHIER-AUTH-02C: the header offers a branch switch only to an account that can switch', () => {
  const ctx = (over: Record<string, unknown>) => m.ctx.mockResolvedValue({ businessId: 'b', businessName: 'Cafe', branchId: 'b1', branchName: 'Main', deviceLabel: null, canSwitchBranch: false, ...over });

  it('a single-branch account sees its assigned branch and NO switch action', async () => {
    ctx({ canSwitchBranch: false });
    render(await CashierAppLayout({ children: null }));
    expect(screen.getByRole('banner')).toHaveTextContent('Cafe · Main');
    expect(screen.queryByTestId('branch-switcher')).not.toBeInTheDocument();
  });

  it('a multi-branch account sees its current branch and the switch action, bound to that branch', async () => {
    ctx({ canSwitchBranch: true });
    render(await CashierAppLayout({ children: null }));
    expect(screen.getByRole('banner')).toHaveTextContent('Cafe · Main');
    expect(screen.getByTestId('branch-switcher')).toHaveAttribute('data-current', 'b1');
  });

  it('no switch action without a bound branch, even if the flag were set (a business-wide session has nothing to switch from)', async () => {
    ctx({ canSwitchBranch: true, branchId: null, branchName: null });
    render(await CashierAppLayout({ children: null }));
    expect(screen.queryByTestId('branch-switcher')).not.toBeInTheDocument();
  });
});

describe('CASHIER-UI-07: Serve, Redeem and This device are the only primary destinations', () => {
  const ctx = (over: Record<string, unknown>) => m.ctx.mockResolvedValue({ businessId: 'b', businessName: 'Cafe', branchId: 'b1', branchName: 'Main', deviceLabel: null, canSwitchBranch: false, ...over });

  it.each([{}, { branchId: null, branchName: null }])('offers no Invite tab and no other management destination (%o)', async (over) => {
    ctx(over);
    render(await CashierAppLayout({ children: null }));
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/cashier', '/cashier/redeem', '/cashier/account']);
    expect(screen.queryByRole('link', { name: 'header.invite' })).not.toBeInTheDocument();
  });
  it.each([
    ['/cashier', 'header.serve'],
    ['/cashier/redeem', 'header.redeem'],
    ['/cashier/account', 'header.account'],
  ])('exposes one current destination on %s', async (path, label) => {
    m.pathname = path;
    render(await CashierAppLayout({ children: null }));
    expect(screen.getByRole('link', { current: 'page' })).toHaveAccessibleName(label);
  });

  it('renders the shared five-dot mark and session-derived identity without examples', async () => {
    ctx({});
    m.me.mockResolvedValue({ fullName: 'River Test Cashier' });
    render(await CashierAppLayout({ children: null }));
    expect(screen.getByRole('img', { name: 'Tentaship' }).querySelectorAll('circle')).toHaveLength(5);
    expect(screen.getByText('Cafe', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Main', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('header.signedInAs: River Test Cashier')).toBeInTheDocument();
  });

});
