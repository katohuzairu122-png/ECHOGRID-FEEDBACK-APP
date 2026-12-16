import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import common from '../../../messages/en/common.json';
import { TranslationNotice } from './translation-notice';

const h = vi.hoisted(() => ({ ack: vi.fn(), path: { value: '/dashboard' } }));
vi.mock('@/lib/actions/translation-governance', () => ({ acknowledgeTranslationNoticeAction: h.ack }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path.value }));
vi.mock('@/components/language-selector', () => ({ LanguageSelector: () => <label>Language<select aria-label="Language"><option>x</option></select></label> }));
beforeEach(() => { vi.clearAllMocks(); h.path.value = '/dashboard'; window.localStorage.clear(); h.ack.mockResolvedValue(undefined); });

const show = (locale: string) => render(<NextIntlClientProvider locale={locale} messages={{ common }}><TranslationNotice /></NextIntlClientProvider>);

it('shows for a machine-drafted language: non-modal, with the honest wording and another language on offer', async () => {
  show('de');
  expect(await screen.findByTestId('translation-notice')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/translated automatically and has not been reviewed by a person/)).toBeVisible();
  expect(screen.getByLabelText('Language')).toBeVisible();
});

it('never shows for the existing languages', () => {
  for (const l of ['en', 'es', 'fr', 'ar']) { const { unmount } = show(l); expect(screen.queryByTestId('translation-notice')).toBeNull(); unmount(); }
});

it('never covers a transaction or sign-in screen', () => {
  for (const p of ['/cashier', '/cashier/scan', '/kiosk', '/login', '/signup']) { h.path.value = p; const { unmount } = show('de'); expect(screen.queryByTestId('translation-notice')).toBeNull(); unmount(); }
});

it('"Understood" hides it, remembers the choice for that language, and asks the server to record it', async () => {
  const user = userEvent.setup();
  const { unmount } = show('de');
  await user.click(await screen.findByRole('button', { name: 'Understood' }));
  expect(screen.queryByTestId('translation-notice')).toBeNull();
  expect(h.ack).toHaveBeenCalledWith('/dashboard');
  unmount();
  show('de');
  expect(screen.queryByTestId('translation-notice')).toBeNull();
  unmount();
  show('hi'); // another language still owes its own notice
  expect(await screen.findByTestId('translation-notice')).toBeVisible();
});
