/**
 * OD-33: platform-administered business verification. PURE module: the seven states, the allowed transitions, what each state permits, and which
 * evidence a submission must carry. Persistence (`business_verifications`, append-only `business_verification_events`) and the DB transition guard
 * mirror these tables; the unit tests pin the two together. This is a separate axis from `businesses.status` (active/suspended/archived, the account
 * lifecycle): losing verification never suspends the account, touches loyalty balances or hides an independently eligible public profile.
 */
export const VERIFICATION_STATES = ['unverified', 'pending', 'under_review', 'verified', 'restricted', 'rejected', 'revoked'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const VERIFICATION_DECISIONS = ['submit', 'start_review', 'request_more_information', 'verify', 'reject', 'restrict', 'revoke', 'reopen', 'expire'] as const;
export type VerificationDecision = (typeof VERIFICATION_DECISIONS)[number];

/** Who may take each decision. The business can only submit; every judgement needs an authorised platform administrator; `expire` is the system's. */
export const DECISION_ACTORS: Record<VerificationDecision, 'business' | 'platform_admin' | 'system'> = {
  submit: 'business', start_review: 'platform_admin', request_more_information: 'platform_admin', verify: 'platform_admin',
  reject: 'platform_admin', restrict: 'platform_admin', revoke: 'platform_admin', reopen: 'platform_admin', expire: 'system',
};

/** decision -> allowed (from -> to). Restoration after a loss is ONLY under_review -> verified, so it always passes through an administrative review. */
export const VERIFICATION_TRANSITIONS: Record<VerificationDecision, ReadonlyArray<readonly [VerificationState, VerificationState]>> = {
  submit: [['unverified', 'pending'], ['rejected', 'pending'], ['revoked', 'pending']],
  start_review: [['pending', 'under_review']],
  request_more_information: [['under_review', 'pending']],
  verify: [['under_review', 'verified']],
  reject: [['under_review', 'rejected']],
  restrict: [['verified', 'restricted']],
  revoke: [['verified', 'revoked'], ['restricted', 'revoked'], ['under_review', 'revoked']],
  reopen: [['verified', 'under_review'], ['restricted', 'under_review']],
  expire: [['verified', 'under_review']],
};

export function transitionTarget(from: VerificationState, decision: VerificationDecision): VerificationState | null {
  return VERIFICATION_TRANSITIONS[decision].find(([f]) => f === from)?.[1] ?? null;
}

/** Decisions that need a recorded reason (everything except the routine progress steps). */
export const DECISIONS_REQUIRING_REASON: ReadonlySet<VerificationDecision> = new Set(['request_more_information', 'reject', 'restrict', 'revoke', 'reopen', 'verify']);

export const VERIFICATION_REASON_CODES = [
  'evidence_accepted', 'evidence_incomplete', 'evidence_unreadable', 'identity_mismatch', 'representation_not_established', 'location_not_established',
  'registration_not_established', 'fraud_or_misrepresentation', 'policy_violation', 'owner_request', 'verification_expired', 'periodic_review', 'other',
] as const;
export type VerificationReasonCode = (typeof VERIFICATION_REASON_CODES)[number];

/**
 * Loss rule. Only `verified` carries the public badge and B2B eligibility. A verified business that falls to any other state loses both at once;
 * everything else (history, balances, ordinary loyalty, an otherwise eligible public profile) is deliberately NOT gated on verification.
 */
export const isVerified = (state: VerificationState): boolean => state === 'verified';

/** A verification that has passed its expiry is no longer verified, whatever the stored state says (the sweep then records the `expire` decision). */
export function effectiveState(state: VerificationState, expiresAt: Date | null, now: Date): VerificationState {
  return state === 'verified' && expiresAt !== null && expiresAt.getTime() <= now.getTime() ? 'under_review' : state;
}

export const ENTITY_TYPES = ['registered_company', 'sole_trader', 'nonprofit'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];
export const DOCUMENT_TYPES = ['registration_certificate', 'operating_location_proof', 'representative_authorisation', 'identity_document', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/**
 * Evidence a submission must carry, by entity type and jurisdiction. Jurisdictions without a company register for sole traders are not hard-coded:
 * where a country is not in the registry-backed list the Owner-approved default (a registration document plus location proof) still applies, and
 * the reviewing administrator may reject on `registration_not_established`. Email verification alone never satisfies any of this.
 */
const NO_REGISTRATION_FOR_SOLE_TRADER = new Set<string>(['GB', 'US', 'CA', 'AU', 'NZ', 'IE']);
export function requiredDocumentTypes(entityType: EntityType, countryCode: string): DocumentType[] {
  const cc = countryCode.trim().toUpperCase();
  const required: DocumentType[] = ['operating_location_proof', 'representative_authorisation'];
  if (entityType === 'registered_company' || entityType === 'nonprofit') required.unshift('registration_certificate');
  else if (!NO_REGISTRATION_FOR_SOLE_TRADER.has(cc)) required.unshift('registration_certificate');
  else required.unshift('identity_document');
  return required;
}

export function missingDocumentTypes(entityType: EntityType, countryCode: string, provided: readonly DocumentType[]): DocumentType[] {
  const have = new Set(provided);
  return requiredDocumentTypes(entityType, countryCode).filter((t) => !have.has(t));
}

/** Default period after which a verification must be reviewed again. */
export const VERIFICATION_VALID_DAYS = 365;
