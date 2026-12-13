import { LogoMark } from '@/components/brand';
import { BusinessAvatar, VerifiedBadge, initialsOf } from './business-avatar';

/**
 * MEDIA-02G: the publisher identity shown at the top of every Create Post screen. Presentation only: it never grants or implies authority (the server
 * decides who may publish what). The identities stay separate: official content is shown as Tentaship Media ONLY on the official screen; a business post
 * always shows the business's own name; a customer post shows the member's Community display name. No private contact data is ever shown. When there is no
 * image the identity shows initials, never a borrowed or invented picture.
 */
export type PublisherKind = 'official' | 'business' | 'customer';


export type PublisherBadge = { logoUrl?: string | null; verified?: boolean; logoAlt?: string; verifiedLabel?: string; verifiedHint?: string };
export function PublisherIdentity({ kind, name, roleLabel, publishingAs, business }: { kind: PublisherKind; name: string; roleLabel: string; publishingAs: string; business?: PublisherBadge }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3" data-testid="publisher-identity" data-kind={kind}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-white" aria-hidden="true">
        {kind === 'official' ? <LogoMark size={28} /> : kind === 'business' ? <BusinessAvatar name={name} logoUrl={business?.logoUrl ?? null} size={44} alt={business?.logoAlt ?? name} /> : <span className="text-sm font-semibold text-neutral-700">{initialsOf(name)}</span>}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-neutral-600">{publishingAs}</p>
        <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900" dir="auto"><span className="truncate" data-testid="publisher-name">{name}</span>{kind === 'business' && business?.verified && business.verifiedLabel ? <VerifiedBadge label={business.verifiedLabel} hint={business.verifiedHint ?? business.verifiedLabel} /> : null}</p>
        <p className="text-xs text-neutral-600">{roleLabel}</p>
      </div>
    </div>
  );
}
