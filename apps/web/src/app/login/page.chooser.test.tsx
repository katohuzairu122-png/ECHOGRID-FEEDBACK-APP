import { screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../messages/en/auth.json';
import es from '../../../messages/es/auth.json';
import fr from '../../../messages/fr/auth.json';
import ar from '../../../messages/ar/auth.json';
import LoginPage from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/actions/unified-auth', () => ({ unifiedSignInAction: vi.fn() }));
vi.mock('@/components/language-selector', () => ({ LanguageSelector: () => null }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { auth: en }, namespace: namespace as never }),
}));

const render = async (sp: { role?: string; next?: string }) => renderWithIntl(await LoginPage({ searchParams: Promise.resolve(sp) }));

describe('sign-in entry: choose customer or business account (LOGIN-CHOOSER-01)', () => {
  it('asks first and offers both paths without showing a password field', async () => {
    await render({});
    expect(screen.getByRole('heading', { name: 'Choose how to sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Business sign in' })).toHaveAttribute('href', '/login?role=business');
    expect(screen.getByRole('link', { name: 'Customer sign in' })).toHaveAttribute('href', '/loyalty/login');
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/signup');
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });
  it('goes straight to the form for ?role=business and for internal ?next= redirects', async () => {
    await render({ role: 'business' });
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });
  it('goes straight to the form for an internal ?next= and ignores an external one', async () => {
    const { unmount } = await render({ next: '/dashboard/loyalty' });
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    unmount();
    await render({ next: 'https://evil.example/' });
    expect(screen.getByRole('heading', { name: 'Choose how to sign in' })).toBeInTheDocument();
  });
  it('ships the chooser strings in all four languages', () => {
    for (const m of [es, fr, ar]) expect(Object.keys((m as typeof en).loginChooser).sort()).toEqual(Object.keys(en.loginChooser).sort());
  });
});
