import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { EligibilityView, PostEligibility } from '@/lib/business-posts';

/**
 * MEDIA-FINAL-01C: the five explanations of publishing eligibility (eligible, missing requirements, pending review, restricted, unavailable under current
 * policy). Presentation only: the state comes from the server and the API re-checks every action. No enforcement detail, risk score or threshold is ever shown.
 */
export function EligibilityPanel({ view, eligibility }: { view: EligibilityView; eligibility: PostEligibility | null }) {
  const te = useTranslations('loyalty.richEditor.eligibility');
  const t = useTranslations('businessCommunity.posts.eligibility');
  // TSL-COMMUNITY-ACCESS-R01: no new wording; the existing billing strings name the missing paid plan and the destination.
  const tb = useTranslations('dashboard.billing.entitlements');
  return (
    <section aria-labelledby="post-eligibility" className="mt-3 rounded-md border border-neutral-200 p-3 text-sm" data-testid="eligibility-state" data-state={view}>
      <h2 id="post-eligibility" className="font-medium">{te(`${view}.title`)}</h2>
      <p className="mt-1" role="status">{te(`${view}.body`)}</p>
      {view === 'missing_requirements' && eligibility && eligibility.missing.length > 0 ? (
        <ul className="mt-2 list-disc ps-5">
          {eligibility.missing.map((m) => (
            <li key={m}>{m === 'profile_published' ? t(`profile.${eligibility.publicationState}`) : m === 'paid_plan' ? tb('noPlan') : t('inactive')}</li>
          ))}
        </ul>
      ) : null}
      {(view === 'missing_requirements' || view === 'pending_review') && eligibility && eligibility.missing.includes('profile_published') ? (
        <Link href="/dashboard/profile/public" className="mt-2 inline-block font-medium underline underline-offset-4">{t('manageProfile')}</Link>
      ) : null}
      {view === 'missing_requirements' && eligibility?.missing.includes('paid_plan') ? (
        <Link href="/dashboard/billing" className="mt-2 inline-block font-medium underline underline-offset-4">{tb('upgrade')}</Link>
      ) : null}
      {view === 'restricted' ? (
        <Link href="/dashboard/community/notices" className="mt-2 inline-block font-medium underline underline-offset-4">{te('restricted.next')}</Link>
      ) : null}
      <p className="mt-2 text-xs text-neutral-600">{t('b2bNote')}</p>
    </section>
  );
}
