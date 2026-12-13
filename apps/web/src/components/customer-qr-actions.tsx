import Link from 'next/link';
import { createBranchQrTranslator } from '@/i18n/branch-qr';
import type { loadMessages } from '@/i18n/load-messages';
import { resolveOptionalQrActions } from '@/lib/optional-qr-actions';

export async function CustomerQrActions({ token, locale, messages }: { token: string; locale: string; messages: Awaited<ReturnType<typeof loadMessages>> }) {
  const next = `/loyalty/${encodeURIComponent(token)}`;
  const result = await resolveOptionalQrActions(token);
  const t = createBranchQrTranslator(locale, messages);
  if (!result) {
    return (
      <nav aria-label={t('activities')} className="mt-5 flex flex-wrap gap-3">
        <a href={`/feedback/${encodeURIComponent(token)}?feedback=1#feedback-form`} className="rounded-lg ws-solid px-5 py-3">
          {t('feedback')}
        </a>
        <Link
          href={next}
          className="rounded-lg border px-5 py-3"
        >
          {t('enterAccount')}
        </Link>
      </nav>
    );
  }
  const actions = new Set(result.actions);
  return (
    <nav
      aria-label={t('authorizedActivities')}
      className="mt-5 flex flex-wrap items-start gap-3"
    >
      {actions.has('LEAVE_FEEDBACK') && (
        <a href={`/feedback/${encodeURIComponent(token)}?feedback=1#feedback-form`} className="rounded-lg ws-solid px-5 py-3">
          {t('feedback')}
        </a>
      )}
      {actions.has('JOIN_LOYALTY') && (
        <Link href={next} className="rounded-lg ws-solid px-5 py-3">{t('join')}</Link>
      )}
      {actions.has('TAKE_SURVEY') &&
        result.surveyCampaigns.map((campaign) => (
          <Link
            key={campaign.campaignId}
            href={`/loyalty/dashboard/surveys/${campaign.campaignId}`}
            className="rounded-lg border px-5 py-3"
          >
            {t('survey', { name: campaign.name })}
          </Link>
        ))}
      {actions.has('OPEN_LOYALTY_CARD') && (
        <Link
          href={`/loyalty/dashboard/${result.businessId}`}
          className="rounded-lg border px-5 py-3"
        >
          {t('account')}
        </Link>
      )}
      {actions.has('VIEW_REWARDS') && (
        <Link
          href={`/loyalty/dashboard/${result.businessId}`}
          className="rounded-lg border px-5 py-3"
        >
          {t('rewards')}
        </Link>
      )}
      {actions.has('OPEN_LOYALTY_CARD') && (
        <Link
          href={`/loyalty/${encodeURIComponent(token)}`}
          className="rounded-lg border px-5 py-3"
        >
          {t('customerQr')}
        </Link>
      )}
      {actions.has('SETTLE_ORPHAN_REWARD') && (
        <p lang="en" dir="ltr" className="w-full text-sm">
          You may request orphan reward settlement with this business. Settlement requires separate
          access consent, business acceptance and completion consent.
        </p>
      )}
    </nav>
  );
}
