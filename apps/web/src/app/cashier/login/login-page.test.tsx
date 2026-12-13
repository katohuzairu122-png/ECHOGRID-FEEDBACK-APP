import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Children, isValidElement } from 'react';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  access: vi.fn(),
  refresh: vi.fn(),
  host: vi.fn(),
  hasCookie: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;replace;${to};307;` });
  }),
}));
vi.mock('next/navigation', () => ({ redirect: m.redirect }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: m.host }), cookies: async () => ({ has: m.hasCookie }) }));
vi.mock('@/lib/cashier/session', () => ({ getCashierAccessToken: m.access, getCashierRefreshToken: m.refresh }));
vi.mock('./cashier-login-form', () => ({ CashierLoginForm: () => 'FORM' }));
vi.mock('@/components/cashier/cashier-language-offer', () => ({ CashierLanguageOffer: () => 'OFFER' }));

import CashierLoginPage from './page';
import { CashierLanguageOffer } from '@/components/cashier/cashier-language-offer';

const go = (reason?: string) =>
  CashierLoginPage({ searchParams: Promise.resolve(reason ? { reason } : {}) }).then(
    (r) => ({ rendered: r }),
    (e: { digest?: string }) => ({ to: e.digest }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue(undefined);
  m.refresh.mockResolvedValue(undefined);
  m.host.mockReturnValue(null);
  m.hasCookie.mockReturnValue(false);
});

afterEach(() => vi.unstubAllEnvs());

describe('cashier sign-in page routing (no redirect loops)', () => {
  it('shows the form to a device with no session', async () => {
    expect(await go()).toHaveProperty('rendered');
  });
  it('renders the language offer only on a fresh terminal at the configured cashier origin', async () => {
    const host = 'cashier.echo-grid.uk';
    vi.stubEnv('CASHIER_HOST', host);
    vi.stubEnv('CASHIER_APP_URL', `https://${host}`);
    m.host.mockReturnValue(host);
    const offers = async () => {
      const page = await CashierLoginPage({ searchParams: Promise.resolve({}) });
      return Children.toArray(page.props.children).some((child) => isValidElement(child) && child.type === CashierLanguageOffer);
    };
    expect(await offers()).toBe(true);
    m.hasCookie.mockReturnValue(true);
    expect(await offers()).toBe(false);
  });
  it('sends a device with a live access token to the counter', async () => {
    m.access.mockResolvedValue('a');
    m.refresh.mockResolvedValue('r');
    expect(await go()).toEqual({ to: expect.stringContaining('/cashier;') });
  });
  it('sends a device with only a refresh token to the refresh handler', async () => {
    m.refresh.mockResolvedValue('r');
    expect(await go()).toEqual({ to: expect.stringContaining('/cashier/session/refresh') });
  });
  it('after a failed refresh the form is ALWAYS shown, even with cookies still present', async () => {
    m.access.mockResolvedValue('a');
    m.refresh.mockResolvedValue('r');
    expect(await go('session')).toHaveProperty('rendered');
    expect(m.redirect).not.toHaveBeenCalled();
  });
});
