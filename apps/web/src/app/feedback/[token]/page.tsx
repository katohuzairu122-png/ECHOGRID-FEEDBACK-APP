import { canPreviewLanguages } from '@/i18n/local-preview';
import { notFound } from 'next/navigation';
import { CustomerQrActions } from '@/components/customer-qr-actions';
import { SettlementQrEntry } from '@/components/settlement-qr-entry';
import { NextIntlClientProvider } from 'next-intl';
import { LOCALE_REGISTRY, resolveSupportedLocale, type QrResolveDto } from '@echo-grid-feedback/shared-types';
import { publicApiFetch } from '@/lib/public-api-client';
import { ApiError } from '@/lib/api-client';
import { createBranchQrTranslator } from '@/i18n/branch-qr';
import { loadMessages } from '@/i18n/load-messages';
import { getLocaleOverride } from '@/lib/customer-language';
import { LanguageSelector } from '@/components/language-selector';
import { formats } from '@/i18n/formats';
import { FeedbackForm } from './feedback-form';
import { QrScanRecorder } from './qr-scan-recorder';

interface FeedbackLandingPageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ feedback?: string }>;
}

/**
 * The actual "front door" of QR Engagement -- where a customer lands after
 * scanning a branch's QR code. Resolves the token server-side (Server
 * Component, not a client-side fetch) so an invalid/revoked token can
 * short-circuit to notFound() before any client JS loads, and so the
 * initial branch/business name renders with no loading spinner. The
 * interactive form itself (rating, comment, submit) is a separate Client
 * Component -- see feedback-form.tsx.
 */
export default async function FeedbackLandingPage({ params, searchParams }: FeedbackLandingPageProps) {
  const { token } = await params;
  const showFeedback = (await searchParams).feedback === '1';

  let qr: QrResolveDto;
  try {
    qr = await publicApiFetch<QrResolveDto>(`/qr/${token}`);
  } catch (err) {
    // A revoked/unknown token resolves to the same 404 the API deliberately
    // returns for both (enumeration resistance) -- rendered here via the
    // custom not-found.tsx for this route segment. Anything else (a genuine
    // 5xx) is a real unexpected failure and should NOT be silently treated
    // as "this code doesn't exist" -- let it bubble to Next's default error
    // boundary instead.
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  // Fully anonymous: no session, no other route param to resolve a
  // business's locale from -- qr already carries defaultLocale (i18n &
  // Multi-Currency Block 2), so this overrides the root layout's
  // staff-resolved default with the scanned branch's own business locale.
  const locale = (await getLocaleOverride()) ?? resolveSupportedLocale(qr.defaultLocale);
  const messages = await loadMessages(locale, await canPreviewLanguages());
  const t = createBranchQrTranslator(locale, messages);

  return (
    <NextIntlClientProvider locale={locale} messages={messages} formats={formats}>
      <QrScanRecorder token={token} />
      <div className="mx-auto flex w-full max-w-2xl justify-end px-4 pt-4">
        <LanguageSelector className="w-40" />
      </div>
      <section lang={locale} dir={LOCALE_REGISTRY[locale].direction} aria-label={t('section')} className="mx-auto w-full max-w-2xl px-4 pt-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">
          {t('heading')}
        </p>
        <h1 className="mt-2 text-2xl font-bold">{qr.businessName}</h1>
        <p className="mt-1 text-sm text-neutral-600">{qr.branchName}</p>
        <p lang="en" dir="ltr" className="mt-5 text-sm text-neutral-700">
          Choose how you want to engage. Loyalty participation requires customer sign-in and
          server-side eligibility checks. Scanning alone does not authorize points, rewards or
          settlement.
        </p>
        <CustomerQrActions token={token} locale={locale} messages={messages} />
        <SettlementQrEntry token={token} />
      </section>
      {showFeedback && <div id="feedback-form">
        <FeedbackForm
          token={token}
          branchName={qr.branchName}
          businessName={qr.businessName}
          submissionKey={crypto.randomUUID()}
          feedbackForm={qr.feedbackForm ?? null}
        />
      </div>}
    </NextIntlClientProvider>
  );
}
