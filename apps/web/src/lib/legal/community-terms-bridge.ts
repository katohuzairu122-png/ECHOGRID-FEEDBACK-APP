/**
 * LEGAL-CENTER-01F: the read-only account of whether Community joining is open and how its terms relate to the Legal Center. Pure and
 * framework-free. The web decides nothing: it renders what the API returns, and unexpected input is treated as "unknown" (the note is simply
 * not shown), never as a half-rendered or optimistic state. Joining itself stays governed by the existing Community offer.
 */
export type LegalCenterRef = { versionId: string; versionNo: number; effectiveDate: string | null };
export type CommunityTermsBridge =
  | { state: 'no_published_terms'; locale: string }
  | { state: 'awaiting_community_publication'; locale: string; legalCenter: LegalCenterRef }
  | { state: 'available'; locale: string; community: { version: string; effectiveAt: string }; legalCenter: LegalCenterRef | null; match: 'identical' | 'different' | 'not_in_legal_center' };

export const COMMUNITY_TERMS_SLUG = 'community-participation-terms';

/** The exact-version page of the public Legal Center. */
export const legalCenterRefHref = (ref: LegalCenterRef) => `/legal/${COMMUNITY_TERMS_SLUG}/versions/${ref.versionId}`;

const isRef = (value: unknown): value is LegalCenterRef => {
  const v = value as Partial<LegalCenterRef> | null;
  return !!v && typeof v.versionId === 'string' && /^[0-9a-f-]{36}$/i.test(v.versionId) && typeof v.versionNo === 'number';
};

export function readCommunityTermsBridge(value: unknown): CommunityTermsBridge | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.locale !== 'string') return null;
  if (v.state === 'no_published_terms') return { state: 'no_published_terms', locale: v.locale };
  if (v.state === 'awaiting_community_publication' && isRef(v.legalCenter)) return { state: 'awaiting_community_publication', locale: v.locale, legalCenter: v.legalCenter };
  if (v.state === 'available') {
    const c = v.community as { version?: unknown; effectiveAt?: unknown } | null;
    if (!c || typeof c.version !== 'string' || typeof c.effectiveAt !== 'string') return null;
    if (v.match !== 'identical' && v.match !== 'different' && v.match !== 'not_in_legal_center') return null;
    if (v.legalCenter !== null && !isRef(v.legalCenter)) return null;
    return { state: 'available', locale: v.locale, community: { version: c.version, effectiveAt: c.effectiveAt }, legalCenter: (v.legalCenter as LegalCenterRef | null) ?? null, match: v.match };
  }
  return null;
}
