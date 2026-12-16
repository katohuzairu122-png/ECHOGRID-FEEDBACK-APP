import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { PublicProfileForm } from '@/app/dashboard/profile/public/public-profile-form';

/** BDPN-FIX-03C browser fixture: the real business public-listing form, hydrated, with the page language's REAL message catalogue and a stubbed server action. Synthetic data only. */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const params = new URLSearchParams(location.search);
const primary = params.get('primary') ?? 'en';
const empty = { translations: [], locations: [], websiteUrl: null, presentation: null };

createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <PublicProfileForm content={empty} version={0} canSubmit publicationState="unpublished" defaultLocale={primary} />
  </NextIntlClientProvider>,
);
