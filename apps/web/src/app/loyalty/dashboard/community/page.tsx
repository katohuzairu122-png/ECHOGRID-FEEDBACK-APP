import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';
import { getCommunityHub } from '@/lib/community-hub';
import { getLocale } from 'next-intl/server';
import { getCommunityPhoneEligibility, getCommunityTermsOffer } from '@/lib/community-membership';
import { CommunityMembershipControls } from './membership-controls';
import { CommunityHubView } from './community-hub-view';
import { getMyBadges } from '@/lib/tentaship-badges';
import { evaluateMyBadgesAction } from '@/lib/actions/tentaship-badges';
import { loadCommunityTermsBridge } from '@/lib/legal/community-terms-bridge-api';
import { CommunityTermsBridgeNote } from '@/components/legal-center/community-terms-bridge-note';
import { BadgesSection } from '@/components/tentaship-badges/badges-section';

interface CommunityPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Customer Community hub. Rendering only reads; membership mutations require an explicit Server Action. Session protection comes from app/loyalty/dashboard/layout.tsx
 * (customer cookie gate) and from customerApiFetch, which redirects to the customer login on a 401.
 * Only existing customer-authenticated GET endpoints are read; nothing here writes.
 */
export default async function CommunityPage({ searchParams }: CommunityPageProps) {
  const raw = (await searchParams).offset;
  const parsed = Number(Array.isArray(raw) ? raw[0] : raw);
  const offset = Number.isInteger(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : 0;
  const locale = await getLocale();
  const [data, phone, offer, badges, bridge] = await Promise.all([getCommunityHub(offset), getCommunityPhoneEligibility(), getCommunityTermsOffer(resolveExistingContentLocale(locale)), getMyBadges(), loadCommunityTermsBridge()]);
  const controls = data.membership.status === 'ready'
    ? <>
        {/* LEGAL-CENTER-01F: an honest status about the Community terms; it never opens or closes joining (the offer above owns that). */}
        {bridge ? <CommunityTermsBridgeNote status={bridge} /> : null}
        <CommunityMembershipControls status={data.membership.data.membership?.status ?? 'absent'} phone={phone} offer={offer} />
      </> : undefined;
  return (
    <>
      <CommunityHubView data={data} membershipControls={controls} />
      {/* TB-03: only while the independent Tentaship Badges control is open; while closed this renders nothing at all. */}
      {badges.state === 'ready' && <BadgesSection badges={badges.badges} evaluate={evaluateMyBadgesAction} />}
    </>
  );
}
