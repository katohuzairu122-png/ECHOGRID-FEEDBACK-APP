/**
 * LEGAL-CENTER-01G: web model for the Business Services Agreement step of business creation, and for the read-only B2B terms status.
 * Pure and framework-free: the web decides nothing, and any unexpected payload means "no agreement step / no note" (the form stays as it is).
 */
export const BUSINESS_AGREEMENT_SLUG = 'business-services-agreement';
export const B2B_TERMS_SLUG = 'b2b-participation-terms';

export type BusinessAgreementVersion = { versionId: string; versionNo: number; locale: string; title: string; effectiveDate: string | null };
export type BusinessAgreementRequirement = { agreement: BusinessAgreementVersion };

const UUID = /^[0-9a-f-]{36}$/i;

/** The exact-version page of the public Legal Center, so the owner reads the text they are asked to accept. */
export const businessAgreementHref = (v: Pick<BusinessAgreementVersion, 'versionId'>) => `/legal/${BUSINESS_AGREEMENT_SLUG}/versions/${v.versionId}`;

/** `null` unless the API says the step is active AND names a well-formed published version. */
export function readBusinessAgreementRequirement(value: unknown): BusinessAgreementRequirement | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { active?: unknown; agreement?: Partial<BusinessAgreementVersion> | null };
  const a = v.agreement;
  if (v.active !== true || !a || typeof a.versionId !== 'string' || !UUID.test(a.versionId) || typeof a.versionNo !== 'number' || typeof a.locale !== 'string') return null;
  return { agreement: { versionId: a.versionId, versionNo: a.versionNo, locale: a.locale, title: String(a.title ?? ''), effectiveDate: typeof a.effectiveDate === 'string' ? a.effectiveDate : null } };
}

export type LegalCenterRef = { versionId: string; versionNo: number; effectiveDate: string | null };
export type B2bTermsBridge =
  | { state: 'no_published_terms' }
  | { state: 'awaiting_b2b_activation'; legalCenter: LegalCenterRef }
  | { state: 'available'; b2b: { version: string; effectiveAt: string }; legalCenter: LegalCenterRef | null; match: 'identical' | 'different' | 'not_in_legal_center' };

export const b2bLegalCenterHref = (ref: Pick<LegalCenterRef, 'versionId'>) => `/legal/${B2B_TERMS_SLUG}/versions/${ref.versionId}`;

const isRef = (value: unknown): value is LegalCenterRef => {
  const v = value as Partial<LegalCenterRef> | null;
  return !!v && typeof v.versionId === 'string' && UUID.test(v.versionId) && typeof v.versionNo === 'number';
};

export function readB2bTermsBridge(value: unknown): B2bTermsBridge | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (v.state === 'no_published_terms') return { state: 'no_published_terms' };
  if (v.state === 'awaiting_b2b_activation' && isRef(v.legalCenter)) return { state: 'awaiting_b2b_activation', legalCenter: v.legalCenter };
  if (v.state === 'available') {
    const b = v.b2b as { version?: unknown; effectiveAt?: unknown } | null;
    if (!b || typeof b.version !== 'string' || typeof b.effectiveAt !== 'string') return null;
    if (v.match !== 'identical' && v.match !== 'different' && v.match !== 'not_in_legal_center') return null;
    if (v.legalCenter !== null && !isRef(v.legalCenter)) return null;
    return { state: 'available', b2b: { version: b.version, effectiveAt: b.effectiveAt }, legalCenter: (v.legalCenter as LegalCenterRef | null) ?? null, match: v.match };
  }
  return null;
}
