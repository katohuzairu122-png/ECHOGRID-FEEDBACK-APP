import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ host: vi.fn(), has: vi.fn(), access: vi.fn(), refresh: vi.fn(), set: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => ({ get: m.host }), cookies: async () => ({ has: m.has }) }));
vi.mock('./session', () => ({ getCashierAccessToken: m.access, getCashierRefreshToken: m.refresh }));
vi.mock('@/lib/actions/language', () => ({ setLanguageAction: m.set }));
import { acceptCashierLanguageOffer } from './language-handoff-action';
import { canOfferCashierLanguage } from './language-handoff-server';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CASHIER_HOST', 'cashier.echo-grid.uk');
  vi.stubEnv('CASHIER_APP_URL', 'https://cashier.echo-grid.uk');
  m.host.mockReturnValue('cashier.echo-grid.uk');
  m.has.mockReturnValue(false);
  m.access.mockResolvedValue(undefined);
  m.refresh.mockResolvedValue(undefined);
  m.set.mockResolvedValue({ ok: true });
});
afterEach(() => vi.unstubAllEnvs());

describe('fresh terminal language offer', () => {
  it('stores the already-supported choice only after explicitly accepting, and requests browser-only persistence', async () => {
    expect(await canOfferCashierLanguage()).toBe(true);
    expect(m.set).not.toHaveBeenCalled();
    expect(await acceptCashierLanguageOffer('ar')).toBe(true);
    expect(m.set).toHaveBeenCalledWith('ar', true);
  });

  it('never updates another origin, an existing preference, or a terminal with access or refresh credentials', async () => {
    m.host.mockReturnValueOnce('different.test');
    expect(await acceptCashierLanguageOffer('fr')).toBe(false);
    m.has.mockReturnValueOnce(true);
    expect(await acceptCashierLanguageOffer('fr')).toBe(false);
    m.access.mockResolvedValueOnce('synthetic-credential');
    expect(await acceptCashierLanguageOffer('fr')).toBe(false);
    m.refresh.mockResolvedValueOnce('synthetic-credential');
    expect(await acceptCashierLanguageOffer('fr')).toBe(false);
    expect(await acceptCashierLanguageOffer('ur')).toBe(false);
    expect(m.set).not.toHaveBeenCalled();
  });

  it('does not report a saved preference if the existing persistence path fails', async () => {
    m.set.mockResolvedValueOnce({ ok: false });
    expect(await acceptCashierLanguageOffer('es')).toBe(false);
  });
});
