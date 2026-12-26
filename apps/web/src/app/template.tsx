import { headers } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { PATH_HEADER, clientNamespacesForPath } from '@/i18n/client-namespaces';
import { formats } from '@/i18n/formats';

/**
 * PERF-01 follow-up. Unlike the root layout, a template re-renders on every navigation, including client-side ones. On the public entry pages the shell
 * messages the root layout sends are enough; on every other page the full catalogue is provided here, so a click from the landing page to sign-in (or
 * anywhere else) can never show raw translation keys. Nested providers further down (customer dashboard, anonymous QR pages) still override this.
 */
export default async function Template({ children }: Readonly<{ children: React.ReactNode }>) {
  if (clientNamespacesForPath((await headers()).get(PATH_HEADER))) return <>{children}</>;
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  return <NextIntlClientProvider locale={locale} messages={messages} formats={formats}>{children}</NextIntlClientProvider>;
}
