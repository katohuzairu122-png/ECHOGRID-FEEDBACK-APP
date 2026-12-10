import { z } from 'zod';

export const customerMembershipStatusSchema = z.enum([
  'pending',
  'active',
  'suspended',
  'left',
  'business_exited',
  'closed',
]);

export const customerMembershipSchema = z.object({
  id: z.uuid(),
  customerId: z.uuid(),
  businessId: z.uuid(),
  status: customerMembershipStatusSchema,
  joinedAt: z.string(),
  /** Set while status is `left` (the customer ended the membership); null otherwise. */
  leftAt: z.string().nullable(),
  onboardingSource: z.string().nullable(),
  onboardingReference: z.string().nullable(),
});

/**
 * JOIN_LOYALTY consent wordings that have shipped. The version stored on a
 * consent grant says which text the customer saw, so only versions that map to
 * a real wording are accepted. A new wording gets a new entry here, in the web
 * message files and in CURRENT_JOIN_LOYALTY_CONSENT_VERSION, API first.
 */
export const JOIN_LOYALTY_CONSENT_VERSIONS = ['v1'] as const;
export type JoinLoyaltyConsentVersion = (typeof JOIN_LOYALTY_CONSENT_VERSIONS)[number];
export const CURRENT_JOIN_LOYALTY_CONSENT_VERSION: JoinLoyaltyConsentVersion = 'v1';

export const joinCustomerMembershipSchema = z.object({
  qrToken: z.string().min(1),
  /** Literally `true`: the customer ticked the consent box. A join is never accepted without it. */
  consentAccepted: z.literal(true),
  consentVersion: z.enum(JOIN_LOYALTY_CONSENT_VERSIONS).default(CURRENT_JOIN_LOYALTY_CONSENT_VERSION),
  idempotencyKey: z.string().trim().min(8).max(200).optional(),
  /** LEGAL-CENTER-01E: the digest of the programme disclosure the customer was shown. Required by the server only while LOYALTY_JOIN_DISCLOSURE_ENABLED is on. */
  disclosureDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** LEGAL-CENTER-01E: the language the disclosure was shown in (selects which published legal text is pinned). */
  locale: z.enum(['en', 'fr', 'es', 'ar']).optional(),
});

/**
 * CASHIER-AUTH-02D: a customer accepting a cashier-issued, one-time onboarding invitation. Same consent rule as a QR join: the
 * customer must explicitly accept, and the invitation (not the request body) decides the business, branch and cashier.
 */
export const joinAssistedMembershipSchema = z.object({
  inviteToken: z.string().min(1).max(2048),
  consentAccepted: z.literal(true),
  consentVersion: z.enum(JOIN_LOYALTY_CONSENT_VERSIONS).default(CURRENT_JOIN_LOYALTY_CONSENT_VERSION),
  idempotencyKey: z.string().trim().min(8).max(200).optional(),
  /** LEGAL-CENTER-01E: the digest of the programme disclosure the customer was shown. Required by the server only while LOYALTY_JOIN_DISCLOSURE_ENABLED is on. */
  disclosureDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** LEGAL-CENTER-01E: the language the disclosure was shown in (selects which published legal text is pinned). */
  locale: z.enum(['en', 'fr', 'es', 'ar']).optional(),
});
/** LEGAL-CENTER-01E: names the business through the token the customer holds (a business QR or an invitation), exactly one of the two. */
export const joinDisclosureRequestSchema = z.object({
  qrToken: z.string().min(1).max(2048).optional(),
  inviteToken: z.string().min(1).max(2048).optional(),
  locale: z.enum(['en', 'fr', 'es', 'ar']).optional(),
}).refine((v) => (v.qrToken === undefined) !== (v.inviteToken === undefined), { message: 'Provide exactly one of qrToken or inviteToken.' });
/** CASHIER-AUTH-02D: what the customer sees about an invitation BEFORE consenting. Never anything about the cashier. */
export const previewAssistedMembershipSchema = z.object({ inviteToken: z.string().min(1).max(2048) });
export const ASSISTED_INVITE_PREVIEW_STATUSES = ['ready', 'already_member', 'used'] as const;
export type AssistedInvitePreviewStatus = (typeof ASSISTED_INVITE_PREVIEW_STATUSES)[number];
export interface AssistedInvitePreviewDto {
  status: AssistedInvitePreviewStatus;
  businessName: string;
  branchName: string;
  businessId: string;
  expiresAt: string;
}
export type JoinAssistedMembershipInput = z.infer<typeof joinAssistedMembershipSchema>;

export type CustomerMembershipDto = z.infer<typeof customerMembershipSchema>;
export type JoinCustomerMembershipInput = z.infer<typeof joinCustomerMembershipSchema>;

/**
 * LEGAL-CENTER-01E: the programme-specific disclosure a customer reviews BEFORE consenting to join one business's loyalty programme. Purely factual data
 * the platform already holds (business identity, the active programme's public terms including any expiry, the published Terms and Privacy versions).
 * `active: false` while the server gate is off: the join screen then stays exactly as before.
 */
export type JoinDisclosureDto =
  | { active: false }
  | {
      active: true;
      business: { id: string; name: string };
      programme: { type: string; version: number; legacy: boolean; view: import('./loyalty-programme-card').ProgrammeCardView | null; expiryDays: number | null; rewardNames: Record<string, string> } | null;
      terms: { termsVersionId: string; termsVersionNo: number; privacyVersionId: string; privacyVersionNo: number } | null;
      digest: string;
    };
