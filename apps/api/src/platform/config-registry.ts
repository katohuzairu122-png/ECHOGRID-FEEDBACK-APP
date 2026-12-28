/**
 * PCC-18D (Owner decision D-3). The authoritative catalogue of runtime configuration. Every `*_ENABLED` control the API reads is listed with its authority class.
 * A drift test fails when the source reads a control that is not classified here, so no switch can exist outside governance.
 *
 * Classes (D-3): READ_ONLY monitoring only; OPERATIONAL authorised operations; RESTRICTED explicit administrative permission; OWNER_APPROVAL_REQUIRED explicit
 * Owner authorisation; DEPLOYMENT_ONLY the controlled deployment process; PROHIBITED_RUNTIME_WRITE never editable through the console.
 * The runtime write allow-list is EMPTY: the Owner approved the mechanism, but has not yet named any key that may change at runtime, and nothing may be
 * activated by this work. Secrets, signing keys and database credentials are not controls and are never listed or readable here.
 */
export const CONFIG_CLASSES = ['READ_ONLY', 'OPERATIONAL', 'RESTRICTED', 'OWNER_APPROVAL_REQUIRED', 'DEPLOYMENT_ONLY', 'PROHIBITED_RUNTIME_WRITE'] as const;
export type ConfigClass = (typeof CONFIG_CLASSES)[number];

/** Keys the Owner has authorised for runtime change. Empty until the Owner names them (D-3, conditional). */
export const RUNTIME_WRITE_ALLOW_LIST: readonly string[] = [];

/** Every control the API source reads (generated from the source; the drift test keeps it exact). */
export const CONTROL_KEYS: readonly string[] = [
  'ALREADY_ENABLED',
  'AUTOMATION_ENABLED',
  'B2B_CATALOGUE_ENABLED',
  'B2B_INQUIRIES_ENABLED',
  'B2B_RESEARCH_PUBLICATION_ENABLED',
  'B2B_TERMS_ACTIVATION_ENABLED',
  'BUSINESS_AGREEMENT_ENABLED',
  'BUSINESS_ASSETS_ENABLED',
  'CARD_DESIGNS_ENABLED',
  'CASHBACK_LOYALTY_ENABLED',
  'COALITION_LOYALTY_ENABLED',
  'LOYALTY_TRANSITIONS_ENABLED',
  'REFERRAL_LOYALTY_ENABLED',
  'SUBSCRIPTION_LOYALTY_ENABLED',
  'COMMUNICATIONS_ENABLED',
  'COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED',
  'COMMUNITY_CUSTOMER_FOLLOWING_ENABLED',
  'COMMUNITY_CUSTOMER_MEDIA_ENABLED',
  'COMMUNITY_CUSTOMER_POSTS_ENABLED',
  'COMMUNITY_DIRECT_PUBLICATION_ENABLED',
  'COMMUNITY_INTERACTIONS_ENABLED',
  'COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED',
  'COMMUNITY_MEMBERSHIP_JOIN_ENABLED',
  'COMMUNITY_MEMBERSHIP_REJOIN_ENABLED',
  'COMMUNITY_MEMBERSHIP_RESTORE_ENABLED',
  'COMMUNITY_PLATFORM_FEEDBACK_ENABLED',
  'COMMUNITY_POINT_ISSUANCE_ENABLED',
  'COMMUNITY_POST_IMAGES_ENABLED',
  'COMMUNITY_PROFILES_DISCOVERY_ENABLED',
  'COMMUNITY_REVIEWS_ENABLED',
  'COMMUNITY_SCREENING_ENABLED',
  'CRM_DIRECTORY_ENABLED',
  'CUSTOMER_APPEALS_ENABLED',
  'CUSTOMER_DELETION_ENABLED',
  'CUSTOMER_EMAIL_AUTH_ENABLED',
  'CUSTOMER_INTELLIGENCE_ENABLED',
  'CUSTOMER_LEGACY_UPGRADE_ENABLED',
  'CUSTOMER_RECOVERY_ENABLED',
  'ENTITLEMENT_ENFORCEMENT_ENABLED',
  'GOV_ENG_APPEALS_SYNTHETIC_ENABLED',
  'GOV_ENG_FAILURE_EVIDENCE_ENABLED',
  'GOV_ENG_SUPPORT_SYNTHETIC_ENABLED',
  'GOV_ENG_TRACE_ENABLED',
  'GOV_OPS_CONFIDENTIAL_ENABLED',
  'GOV_OPS_LIVE_APPEALS_ENABLED',
  'GOV_OPS_LIVE_CONFIDENTIAL_ENABLED',
  'GOV_OPS_LIVE_SUPPORT_ENABLED',
  'GOV_OPS_TEXT_EVIDENCE_ENABLED',
  'IDENTITY_MERGE_EXECUTION_ENABLED',
  'INTEGRATIONS_ENABLED',
  'INTERVAL_NOT_ENABLED',
  'KIOSK_ENABLED',
  'LEGAL_ACCEPTANCE_ENABLED',
  'LOYALTY_ACCOUNT_REPORTS_ENABLED',
  'LOYALTY_ANALYTICS_ENABLED',
  'LOYALTY_JOIN_DISCLOSURE_ENABLED',
  'LOYALTY_PROMOTIONS_ENABLED',
  'LOYALTY_REDEMPTION_SCHEDULE_ENABLED',
  'NETWORK_BUSINESS_DISTRIBUTION_ENABLED',
  'NETWORK_BUSINESS_PUBLISHING_ENABLED',
  'NETWORK_FEED_ENABLED',
  'NETWORK_OFFICIAL_ATTACHMENTS_ENABLED',
  'NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED',
  'NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED',
  'PCA_CAPABILITY_ENROLLMENT_ENABLED',
  'PLATFORM_IMPERSONATION_ENABLED',
  'PRIVACY_CENTER_ENABLED',
  'QUALITY_ATTACHMENTS_ENABLED',
  'QUALITY_REPORTS_ENABLED',
  'STARTER_CAPACITY_ENFORCEMENT_ENABLED',
  'TCSA_COMMERCIAL_ENABLED',
  'TCSA_EXTENDED_AUDIENCES_ENABLED',
  'TENTASHIP_BADGES_ENABLED',
  'TENTASHIP_DROPS_ENABLED',
  'TENTASHIP_SHUFFLE_DISCOVERY_ENABLED',
  'TENTASHIP_SHUFFLE_ENABLED',
  'TIDCS_PRIVATE_AV_PREVIEW_ENABLED',
  'TRANSLATION_GOVERNANCE_ENABLED',
  'TRANSLATION_NOTICE_ENABLED',
  'VERIFICATION_EVIDENCE_ENABLED',
  'WORKFLOW_NOT_ENABLED',
];

const OWNER_APPROVAL = [
  'NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED', 'NETWORK_FEED_ENABLED', 'TENTASHIP_BADGES_ENABLED', 'TENTASHIP_SHUFFLE_ENABLED', 'TENTASHIP_SHUFFLE_DISCOVERY_ENABLED', 'TENTASHIP_DROPS_ENABLED', 'QUALITY_REPORTS_ENABLED', 'QUALITY_ATTACHMENTS_ENABLED', 'TRANSLATION_NOTICE_ENABLED', 'TRANSLATION_GOVERNANCE_ENABLED',
  'ENTITLEMENT_ENFORCEMENT_ENABLED', 'STARTER_CAPACITY_ENFORCEMENT_ENABLED', 'PLATFORM_IMPERSONATION_ENABLED', 'B2B_RESEARCH_PUBLICATION_ENABLED',
  'NETWORK_BUSINESS_PUBLISHING_ENABLED', 'NETWORK_BUSINESS_DISTRIBUTION_ENABLED', 'COMMUNITY_DIRECT_PUBLICATION_ENABLED', 'COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED',
  'LOYALTY_PROMOTIONS_ENABLED', 'COMMUNICATIONS_ENABLED', 'B2B_TERMS_ACTIVATION_ENABLED', 'PCA_CAPABILITY_ENROLLMENT_ENABLED',
] as const;

const DEPLOYMENT_ONLY = [
  'LEGAL_ACCEPTANCE_ENABLED', 'BUSINESS_AGREEMENT_ENABLED', 'PRIVACY_CENTER_ENABLED', 'CUSTOMER_RECOVERY_ENABLED', 'CUSTOMER_DELETION_ENABLED', 'CUSTOMER_EMAIL_AUTH_ENABLED',
  'CUSTOMER_LEGACY_UPGRADE_ENABLED', 'LOYALTY_JOIN_DISCLOSURE_ENABLED', 'VERIFICATION_EVIDENCE_ENABLED', 'INTEGRATIONS_ENABLED', 'AUTOMATION_ENABLED',
] as const;

/** HFR-12F/G: closed in every deployed environment in CODE (the control is honoured only locally and in tests), so the console never offers to change them. */
const PROHIBITED = ['COMMUNITY_POINT_ISSUANCE_ENABLED', 'IDENTITY_MERGE_EXECUTION_ENABLED'] as const;

export function classifyControl(key: string): ConfigClass {
  if ((PROHIBITED as readonly string[]).includes(key)) return 'PROHIBITED_RUNTIME_WRITE';
  if ((OWNER_APPROVAL as readonly string[]).includes(key)) return 'OWNER_APPROVAL_REQUIRED';
  if ((DEPLOYMENT_ONLY as readonly string[]).includes(key) || key.startsWith('GOV_OPS_') || key.startsWith('GOV_ENG_')) return 'DEPLOYMENT_ONLY';
  return 'READ_ONLY';
}

export function isRuntimeWritable(key: string): boolean {
  const cls = classifyControl(key);
  return RUNTIME_WRITE_ALLOW_LIST.includes(key) && (cls === 'OPERATIONAL' || cls === 'RESTRICTED');
}

export function describeAuthority(cls: ConfigClass): string {
  switch (cls) {
    case 'OWNER_APPROVAL_REQUIRED': return 'Changes need the platform owner and are made through a governed deployment.';
    case 'DEPLOYMENT_ONLY': return 'Changes only through the controlled deployment process.';
    case 'PROHIBITED_RUNTIME_WRITE': return 'Never editable through the console.';
    case 'RESTRICTED': return 'Explicit administrative permission.';
    case 'OPERATIONAL': return 'Authorised operational personnel.';
    default: return 'Monitoring only.';
  }
}

/**
 * Final-completion batch 12 (D-3). The seven keys PROPOSED to the Owner (docs/architecture/builds/TENTASHIP/PCC_OD03_D3_ALLOWLIST_PROPOSAL.md, section 2).
 * This list is a proposal only: it grants nothing. A key becomes writable only when the Owner approves it, it is added to RUNTIME_WRITE_ALLOW_LIST AND it is
 * classified OPERATIONAL or RESTRICTED, three independent steps.
 */
export const PROPOSED_RUNTIME_KEYS: readonly string[] = [
  'COMMUNITY_INTERACTIONS_ENABLED', 'COMMUNITY_REVIEWS_ENABLED', 'COMMUNITY_CUSTOMER_FOLLOWING_ENABLED', 'COMMUNITY_POST_IMAGES_ENABLED',
  'COMMUNITY_CUSTOMER_MEDIA_ENABLED', 'B2B_INQUIRIES_ENABLED', 'B2B_CATALOGUE_ENABLED',
];

export type ConfigChangeDecision =
  | { allowed: true }
  | { allowed: false; code: 'UNKNOWN_KEY' | 'NOT_ALLOW_LISTED' | 'CLASS_NOT_WRITABLE' | 'VALUE_NOT_BOOLEAN' };

/**
 * The single decision point for a runtime change request (permission, audit, concurrency and rollback are enforced around it by the caller). Deny by default:
 * unknown key, a key outside the allow-list, a class that is not OPERATIONAL/RESTRICTED, or a value that is not a boolean is refused. With the real (empty)
 * allow-list every request is refused.
 */
export function evaluateConfigChange(
  key: string,
  value: unknown,
  options: { allowList?: readonly string[]; classify?: (k: string) => ConfigClass } = {},
): ConfigChangeDecision {
  const allowList = options.allowList ?? RUNTIME_WRITE_ALLOW_LIST;
  const classify = options.classify ?? classifyControl;
  if (!CONTROL_KEYS.includes(key)) return { allowed: false, code: 'UNKNOWN_KEY' };
  if (!allowList.includes(key)) return { allowed: false, code: 'NOT_ALLOW_LISTED' };
  const cls = classify(key);
  if (cls !== 'OPERATIONAL' && cls !== 'RESTRICTED') return { allowed: false, code: 'CLASS_NOT_WRITABLE' };
  if (typeof value !== 'boolean') return { allowed: false, code: 'VALUE_NOT_BOOLEAN' };
  return { allowed: true };
}
