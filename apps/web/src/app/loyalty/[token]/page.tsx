import { notFound, redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { resolveSupportedLocale, type QrResolveDto } from '@echo-grid-feedback/shared-types';
import { publicApiFetch } from '@/lib/public-api-client';
import { ApiError } from '@/lib/api-client';
import { hasCustomerSession } from '@/lib/customer-session';
import { loadMessages } from '@/i18n/load-messages';
import { getLocaleOverride } from '@/lib/customer-language';
import { LanguageSelector } from '@/components/language-selector';
import { formats } from '@/i18n/formats';
import { resolveOptionalQrActions } from '@/lib/optional-qr-actions';
import { CheckinPanel } from './checkin-panel';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface LoyaltyCheckinPageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ feedback?: string; autocheckin?: string }>;
}

/**
 * The loyalty counterpart to app/feedback/[token]/page.tsx -- same QR
 * token, same anonymous server-side resolve-or-404 pattern, different
 * destination action (check in for points instead of leaving feedback).
 * This route is always dynamic because its signed-in state comes from the
 * customer cookie written immediately before the OTP redirect.
 */
export default async function LoyaltyCheckinPage({ params, searchParams }: LoyaltyCheckinPageProps) {
  const { token } = await params;
  void searchParams;

  let qr: QrResolveDto;
  try {
    qr = await publicApiFetch<QrResolveDto>(`/qr/${token}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  const signedIn = await hasCustomerSession();
  const resolved = signedIn ? await resolveOptionalQrActions(token) : null;
  if (resolved?.actions.includes('OPEN_LOYALTY_CARD')) redirect('/loyalty/dashboard/qr');

  const locale = resolveSupportedLocale((await getLocaleOverride()) ?? qr.defaultLocale);
  const messages = await loadMessages(locale);

  return (
    <NextIntlClientProvider locale={locale} messages={messages} formats={formats}>
      <div className="mx-auto flex w-full max-w-2xl justify-end px-4 pt-4">
        <LanguageSelector className="w-40" />
      </div>
      <CheckinPanel
        token={token}
        branchName={qr.branchName}
        businessName={qr.businessName}
        signedIn={Boolean(resolved)}
        canJoin={Boolean(resolved?.actions.includes('JOIN_LOYALTY'))}
      />
    </NextIntlClientProvider>
  );
}
