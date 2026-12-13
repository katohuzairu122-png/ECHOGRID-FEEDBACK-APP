import { canPreviewLanguages } from '@/i18n/local-preview';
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
import { loadJoinDisclosure } from '@/lib/legal/join-disclosure';
import { CheckinPanel } from './checkin-panel';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface LoyaltyCheckinPageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ feedback?: string; autocheckin?: string }>;
}

/** Validates the business QR and resolves enrollment eligibility without awarding visits or points. */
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

  // LEGAL-CENTER-01E: the programme disclosure, only for a signed-in customer who can join; null (and the screen unchanged) while the API gate is off.
  const canJoin = Boolean(resolved?.actions.includes('JOIN_LOYALTY'));
  const disclosure = canJoin ? await loadJoinDisclosure({ qrToken: token }, `/loyalty/${encodeURIComponent(token)}`) : null;
  const locale = (await getLocaleOverride()) ?? resolveSupportedLocale(qr.defaultLocale);
  const messages = await loadMessages(locale, await canPreviewLanguages());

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
        canJoin={canJoin}
        disclosure={disclosure}
      />
    </NextIntlClientProvider>
  );
}
