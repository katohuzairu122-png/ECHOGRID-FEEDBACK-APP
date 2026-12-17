import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { SectionCard } from '@/components/network/section-card';

export type Overview = {
  participation: 'active' | 'suspended' | 'withdrawn' | 'not_enrolled';
  verification: 'unverified' | 'pending' | 'under_review' | 'verified' | 'restricted' | 'rejected' | 'revoked';
  profilePublished: boolean;
  profileConfigured: boolean | null;
  discoverability: boolean | null;
  fullCommercialAccess: boolean;
  publishedListings: number | null;
  activePartnerships: number;
  communications: { incoming: number; outgoing: number; unread: number } | null;
  /** B2B-ACTIVATION-01; absent from an older API, so readers must not assume it. */
  terms?: { active: boolean; version: string | null; acceptedCurrent: boolean; awaitingEnrollment: boolean };
  controls?: { catalogue: boolean; inquiries: boolean };
};

export async function CommercialOverview({ data }: { data: Overview }) {
  const [t, db, fmt] = await Promise.all([getTranslations('b2b.overview'), getTranslations('b2b.dashboard'), getFormatter()]);
  const facts = [
    [db('participation'), db(data.participation === 'not_enrolled' ? 'notEnrolled' : data.participation)],
    [t('verification'), t(`verificationState.${data.verification}`)],
    [t('access'), t(data.fullCommercialAccess ? 'commercial' : 'preview')],
    [t('profile'), t(data.profilePublished ? 'published' : 'notPublished')],
    [db('partnerships'), fmt.number(data.activePartnerships)],
  ];
  if (data.profileConfigured !== null) facts.push([t('commercialProfile'), t(data.profileConfigured ? 'configured' : 'setupNeeded')]);
  if (data.discoverability !== null) facts.push([t('discoverability'), t(data.discoverability ? 'visible' : 'hidden')]);
  if (data.publishedListings !== null) facts.push([t('listings'), fmt.number(data.publishedListings)]);
  if (data.communications) facts.push(
    [t('incoming'), fmt.number(data.communications.incoming)], [t('outgoing'), fmt.number(data.communications.outgoing)],
    [t('unread'), fmt.number(data.communications.unread)],
  );
  return <SectionCard id="overview" headingId="overview-heading" title={t('title')}>
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {facts.map(([label, value]) => <div className="grid gap-1 rounded-lg bg-neutral-100 p-3" key={label}>
        <dt className="text-sm text-neutral-600">{label}</dt><dd className="text-base font-semibold text-neutral-900">{value}</dd>
      </div>)}
    </dl>
    <Link className="mt-4 inline-block text-sm font-medium underline underline-offset-4" href="#commercial-notifications">{t('recentActivity')}</Link>
  </SectionCard>;
}
