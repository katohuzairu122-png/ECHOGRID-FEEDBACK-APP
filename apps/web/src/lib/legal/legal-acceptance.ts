/**
 * LEGAL-CENTER-01D shared model for registration-time acceptance. Pure and framework-free. The web never decides whether
 * acceptance is required or which versions are current: it renders only what the API returns, and the API re-checks every
 * submitted version id on the server.
 */
export type AcceptanceVersion = {
  slug: string; versionId: string; versionNo: number; locale: string; jurisdiction: string;
  title: string; effectiveDate: string | null; contentDigest: string;
};
export type AcceptanceRequirements = { active: boolean; terms: AcceptanceVersion | null; privacy: AcceptanceVersion | null };
export type AcceptanceItem = {
  purpose: 'terms_acceptance' | 'privacy_notice_presented'; version: AcceptanceVersion; accepted: boolean; reason: 'current' | 'first' | 'new_version';
};
export type AcceptanceStatus = { active: boolean; required: boolean; items: AcceptanceItem[] };

/** The exact-version page of the public Legal Center (LC-01B), so the customer reads the text they are asked to accept. */
export const acceptanceVersionHref = (v: Pick<AcceptanceVersion, 'slug' | 'versionId'>) => `/legal/${v.slug}/versions/${v.versionId}`;

/** Narrowing for an API payload: anything unexpected is treated as "no acceptance step", never as a half-rendered form. */
export function readRequirements(value: unknown): AcceptanceRequirements | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<AcceptanceRequirements>;
  return v.active === true && isVersion(v.terms) && isVersion(v.privacy)
    ? { active: true, terms: v.terms, privacy: v.privacy } : null;
}
function isVersion(value: unknown): value is AcceptanceVersion {
  const v = value as Partial<AcceptanceVersion> | null;
  return !!v && typeof v.versionId === 'string' && typeof v.slug === 'string' && typeof v.versionNo === 'number';
}
export function readStatus(value: unknown): AcceptanceStatus | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<AcceptanceStatus>;
  if (typeof v.active !== 'boolean' || typeof v.required !== 'boolean' || !Array.isArray(v.items)) return null;
  return { active: v.active, required: v.required, items: v.items.filter((i): i is AcceptanceItem => !!i && isVersion((i as AcceptanceItem).version)) };
}
