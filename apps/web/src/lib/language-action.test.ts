import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
const set = vi.fn();
const preview = vi.fn();
vi.mock('@/i18n/local-preview', () => ({ canPreviewLanguages: () => preview() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));
const getCustomerToken = vi.fn();
vi.mock('@/lib/customer-session', () => ({ getCustomerToken: () => getCustomerToken() }));
vi.mock('@/lib/api-client', () => ({ API_BASE_URL: 'https://api.test' }));

import { setLanguageAction } from './actions/language';
import { BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';

describe('setLanguageAction', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    preview.mockResolvedValue(false);
    vi.stubGlobal('fetch', fetchMock);
  });

  it('rejects an unsupported locale without side effects', async () => {
    expect(await setLanguageAction('ja')).toEqual({ ok: false });
    expect(set).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('local Urdu selection writes only the existing cookie, even if an account is signed in', async () => {
    preview.mockResolvedValue(true);
    getCustomerToken.mockResolvedValue('test-token');
    expect(await setLanguageAction('ur')).toEqual({ ok: true });
    expect(set).toHaveBeenCalledWith('ff_locale', 'ur', expect.objectContaining({ path: '/', sameSite: 'lax' }));
    expect(getCustomerToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(BATCH_2_DRAFT_LOCALES)('honors the real release gate for signed-in %s preferences', async locale => {
    getCustomerToken.mockResolvedValue('synthetic-token');
    fetchMock.mockResolvedValue(new Response('{}'));
    const active = LOCALE_REGISTRY[locale].available;
    expect(await setLanguageAction(locale)).toEqual({ ok: active });
    if (active) {
      expect(fetchMock).toHaveBeenCalledWith('https://api.test/api/v1/customer-language', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ locale }) }));
      expect(set).toHaveBeenCalledWith('ff_locale', locale, expect.any(Object));
    } else {
      expect(fetchMock).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    }
  });

  it('anonymous visitor: sets the cookie only', async () => {
    getCustomerToken.mockResolvedValue(undefined);
    expect(await setLanguageAction('fr')).toEqual({ ok: true });
    expect(set).toHaveBeenCalledWith('ff_locale', 'fr', expect.objectContaining({ path: '/', sameSite: 'lax' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed-in customer: sets the cookie and persists to the API with their token', async () => {
    getCustomerToken.mockResolvedValue('tok');
    fetchMock.mockResolvedValue(new Response('{}'));
    expect(await setLanguageAction('ar')).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/api/v1/customer-language', expect.objectContaining({
      method: 'PUT',
      headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      body: JSON.stringify({ locale: 'ar' }),
    }));
  });

  it('does not report a switch when account persistence fails', async () => {
    getCustomerToken.mockResolvedValue('tok');
    fetchMock.mockRejectedValue(new Error('network'));
    expect(await setLanguageAction('es')).toEqual({ ok: false });
    expect(set).not.toHaveBeenCalled();
  });

  it('preserves the previous choice when the server rejects the change', async () => {
    getCustomerToken.mockResolvedValue('tok');
    fetchMock.mockResolvedValue(new Response(null, { status: 429 }));
    expect(await setLanguageAction('es')).toEqual({ ok: false });
    expect(set).not.toHaveBeenCalled();
  });
});
