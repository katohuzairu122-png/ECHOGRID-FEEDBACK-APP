import Link from 'next/link';
import { resolveOptionalQrActions } from '@/lib/optional-qr-actions';

export async function CustomerQrActions({ token }: { token: string }) {
  const next = `/loyalty/${encodeURIComponent(token)}`;
  const result = await resolveOptionalQrActions(token);
  if (!result) {
    return (
      <nav aria-label="Branch activities" className="mt-5 flex flex-wrap gap-3">
        <a href={`/feedback/${encodeURIComponent(token)}?feedback=1#feedback-form`} className="rounded-lg ws-solid px-5 py-3">
          Leave feedback
        </a>
        <Link
          href={next}
          className="rounded-lg border px-5 py-3"
        >
          Enter your loyalty account
        </Link>
      </nav>
    );
  }
  const actions = new Set(result.actions);
  return (
    <nav
      aria-label="Server-authorized branch activities"
      className="mt-5 flex flex-wrap items-start gap-3"
    >
      {actions.has('LEAVE_FEEDBACK') && (
        <a href={`/feedback/${encodeURIComponent(token)}?feedback=1#feedback-form`} className="rounded-lg ws-solid px-5 py-3">
          Leave feedback
        </a>
      )}
      {actions.has('JOIN_LOYALTY') && (
        <Link href={next} className="rounded-lg ws-solid px-5 py-3">Join loyalty</Link>
      )}
      {actions.has('TAKE_SURVEY') &&
        result.surveyCampaigns.map((campaign) => (
          <Link
            key={campaign.campaignId}
            href={`/loyalty/dashboard/surveys/${campaign.campaignId}`}
            className="rounded-lg border px-5 py-3"
          >
            Take survey: {campaign.name}
          </Link>
        ))}
      {actions.has('OPEN_LOYALTY_CARD') && (
        <Link
          href={`/loyalty/dashboard/${result.businessId}`}
          className="rounded-lg border px-5 py-3"
        >
          My loyalty account
        </Link>
      )}
      {actions.has('VIEW_REWARDS') && (
        <Link
          href={`/loyalty/dashboard/${result.businessId}`}
          className="rounded-lg border px-5 py-3"
        >
          View rewards
        </Link>
      )}
      {actions.has('OPEN_LOYALTY_CARD') && (
        <Link
          href={`/loyalty/${encodeURIComponent(token)}`}
          className="rounded-lg border px-5 py-3"
        >
          Open customer QR
        </Link>
      )}
      {actions.has('SETTLE_ORPHAN_REWARD') && (
        <p className="w-full text-sm">
          You may request orphan reward settlement with this business. Settlement requires separate
          access consent, business acceptance and completion consent.
        </p>
      )}
    </nav>
  );
}
