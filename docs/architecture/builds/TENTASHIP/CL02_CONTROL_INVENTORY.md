# CL-02 MASTER-ACTIVATION: runtime control inventory (2026-12-18)

Source: every `*_ENABLED` name read by `apps/api/src` (67 controls) against the committed `apps/api/wrangler.toml` (`[vars]` = production, `[env.staging.vars]` = staging). Values are the committed configuration, not a live Cloudflare readback. Every control is fail-closed: it is active only when exactly `"true"`.

- On in production: **29**. On in staging only: **4**. Off in both (absent from config): **34**.

## Completed but disabled (absent from both environments)

`B2B_CATALOGUE_ENABLED`, `B2B_INQUIRIES_ENABLED`, `B2B_TERMS_ACTIVATION_ENABLED`, `BUSINESS_AGREEMENT_ENABLED`, `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED`, `COMMUNITY_CUSTOMER_FOLLOWING_ENABLED`, `COMMUNITY_CUSTOMER_MEDIA_ENABLED`, `COMMUNITY_CUSTOMER_POSTS_ENABLED`, `COMMUNITY_DIRECT_PUBLICATION_ENABLED`, `COMMUNITY_INTERACTIONS_ENABLED`, `COMMUNITY_PLATFORM_FEEDBACK_ENABLED`, `COMMUNITY_POST_IMAGES_ENABLED`, `COMMUNITY_PROFILES_DISCOVERY_ENABLED`, `COMMUNITY_REVIEWS_ENABLED`, `GOV_ENG_APPEALS_SYNTHETIC_ENABLED`, `GOV_ENG_FAILURE_EVIDENCE_ENABLED`, `GOV_ENG_SUPPORT_SYNTHETIC_ENABLED`, `GOV_OPS_CONFIDENTIAL_ENABLED`, `GOV_OPS_LIVE_APPEALS_ENABLED`, `GOV_OPS_LIVE_CONFIDENTIAL_ENABLED`, `GOV_OPS_LIVE_SUPPORT_ENABLED`, `GOV_OPS_TEXT_EVIDENCE_ENABLED`, `LEGAL_ACCEPTANCE_ENABLED`, `LOYALTY_ACCOUNT_REPORTS_ENABLED`, `LOYALTY_JOIN_DISCLOSURE_ENABLED`, `LOYALTY_REDEMPTION_SCHEDULE_ENABLED`, `NETWORK_OFFICIAL_ATTACHMENTS_ENABLED`, `PRIVACY_CENTER_ENABLED`, `QUALITY_REPORTS_ENABLED`, `STARTER_CAPACITY_ENFORCEMENT_ENABLED`, `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED`, `TRANSLATION_GOVERNANCE_ENABLED`, `TRANSLATION_NOTICE_ENABLED`

These stay off: each needs a precondition outside engineering (approved legal text, counsel definitions, human language review, partner terms) or an Owner activation order. None was enabled by this change.

## Table

| Control | Production | Staging | Note |
|---|---|---|---|
| `AUTOMATION_ENABLED` | on | on |  |
| `B2B_CATALOGUE_ENABLED` | off | off |  |
| `B2B_INQUIRIES_ENABLED` | off | off |  |
| `B2B_RESEARCH_PUBLICATION_ENABLED` | on | on |  |
| `B2B_TERMS_ACTIVATION_ENABLED` | off | off |  |
| `BUSINESS_AGREEMENT_ENABLED` | off | off |  |
| `BUSINESS_ASSETS_ENABLED` | on | on |  |
| `CARD_DESIGNS_ENABLED` | on | on |  |
| `COMMUNICATIONS_ENABLED` | on | on |  |
| `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED` | off | off |  |
| `COMMUNITY_CUSTOMER_FOLLOWING_ENABLED` | off | off |  |
| `COMMUNITY_CUSTOMER_MEDIA_ENABLED` | off | off |  |
| `COMMUNITY_CUSTOMER_POSTS_ENABLED` | off | off |  |
| `COMMUNITY_DIRECT_PUBLICATION_ENABLED` | off | off |  |
| `COMMUNITY_INTERACTIONS_ENABLED` | off | off |  |
| `COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED` | on | on |  |
| `COMMUNITY_MEMBERSHIP_JOIN_ENABLED` | on | on | On, but joining stays closed until approved Community terms are published (fail-closed). |
| `COMMUNITY_MEMBERSHIP_REJOIN_ENABLED` | on | on |  |
| `COMMUNITY_MEMBERSHIP_RESTORE_ENABLED` | on | on |  |
| `COMMUNITY_PLATFORM_FEEDBACK_ENABLED` | off | off |  |
| `COMMUNITY_POST_IMAGES_ENABLED` | off | off |  |
| `COMMUNITY_PROFILES_DISCOVERY_ENABLED` | off | off |  |
| `COMMUNITY_REVIEWS_ENABLED` | off | off |  |
| `COMMUNITY_SCREENING_ENABLED` | off | on |  |
| `CRM_DIRECTORY_ENABLED` | on | on |  |
| `CUSTOMER_APPEALS_ENABLED` | off | off | MASTER-02c (added after this inventory was taken; absent from config, off by default) |
| `CUSTOMER_DELETION_ENABLED` | on | on |  |
| `CUSTOMER_EMAIL_AUTH_ENABLED` | on | on |  |
| `CUSTOMER_INTELLIGENCE_ENABLED` | on | on |  |
| `CUSTOMER_LEGACY_UPGRADE_ENABLED` | on | on |  |
| `CUSTOMER_RECOVERY_ENABLED` | on | on |  |
| `ENTITLEMENT_ENFORCEMENT_ENABLED` | on | on |  |
| `GOV_ENG_APPEALS_SYNTHETIC_ENABLED` | off | off |  |
| `GOV_ENG_FAILURE_EVIDENCE_ENABLED` | off | off |  |
| `GOV_ENG_SUPPORT_SYNTHETIC_ENABLED` | off | off |  |
| `GOV_ENG_TRACE_ENABLED` | off | on |  |
| `GOV_OPS_CONFIDENTIAL_ENABLED` | off | off |  |
| `GOV_OPS_LIVE_APPEALS_ENABLED` | off | off |  |
| `GOV_OPS_LIVE_CONFIDENTIAL_ENABLED` | off | off |  |
| `GOV_OPS_LIVE_SUPPORT_ENABLED` | off | off |  |
| `GOV_OPS_TEXT_EVIDENCE_ENABLED` | off | off |  |
| `INTEGRATIONS_ENABLED` | on | on |  |
| `KIOSK_ENABLED` | on | on |  |
| `LEGAL_ACCEPTANCE_ENABLED` | off | off |  |
| `LOYALTY_ACCOUNT_REPORTS_ENABLED` | off | off |  |
| `LOYALTY_ANALYTICS_ENABLED` | on | on |  |
| `LOYALTY_JOIN_DISCLOSURE_ENABLED` | off | off |  |
| `LOYALTY_PROMOTIONS_ENABLED` | on | on |  |
| `LOYALTY_REDEMPTION_SCHEDULE_ENABLED` | off | off |  |
| `NETWORK_BUSINESS_DISTRIBUTION_ENABLED` | on | on |  |
| `NETWORK_BUSINESS_PUBLISHING_ENABLED` | on | on |  |
| `NETWORK_FEED_ENABLED` | on | on | Network feed. Owner approved (OD-38). |
| `NETWORK_OFFICIAL_ATTACHMENTS_ENABLED` | off | off |  |
| `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` | on | on |  |
| `NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED` | off | on |  |
| `PCA_CAPABILITY_ENROLLMENT_ENABLED` | off | on | CL-02: activated in staging only for internal testing; inert until operator publishes terms. |
| `PLATFORM_IMPERSONATION_ENABLED` | on | on |  |
| `PRIVACY_CENTER_ENABLED` | off | off |  |
| `QUALITY_REPORTS_ENABLED` | off | off |  |
| `STARTER_CAPACITY_ENFORCEMENT_ENABLED` | off | off |  |
| `TENTASHIP_BADGES_ENABLED` | on | on | Badge definitions admin and badge reads/evaluation; no prize. Owner approved (OD-38). |
| `TENTASHIP_DROPS_ENABLED` | on | on | Drops sponsorship/inventory admin, synthetic harness, no payment or customer route. Owner approved (OD-38). |
| `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` | off | off |  |
| `TENTASHIP_SHUFFLE_ENABLED` | on | on | Legacy prize-era Shuffle admin. State changes are retired in code (409 SHUFFLE_PRIZE_RETIRED); reads of history stay available. Replaced by TENTASHIP_SHUFFLE_DISCOVERY_ENABLED (off). |
| `TRANSLATION_GOVERNANCE_ENABLED` | off | off |  |
| `TRANSLATION_NOTICE_ENABLED` | off | off |  |
| `VERIFICATION_EVIDENCE_ENABLED` | on | on |  |

## Changes made by CL-02

- `PCA_CAPABILITY_ENROLLMENT_ENABLED` set to `"true"` in the staging vars table only, with a configuration test pinning that scope. Production and all other configs keep it absent. It is inert until an operator publishes participation terms (none are seeded) and still requires business-wide owner authority with `billing:manage`.
- No other control value was changed. Prize-era Shuffle was already retired in code (state-changing routes refuse with 409 regardless of the control), so no further removal was made; its history stays readable.

## Dependencies checked

- Capability enrollment: tables from migration 0185 exist on staging (verified by read-only catalog query); platform operator routes are separate and unchanged.
- Community controls depend on published terms: none are published, so joining and customer activity remain closed whatever the control values.

## Not done here

- Production activation of anything (public onboarding stays prohibited).
- Business exit-governance runtime integration beyond the operator-only API already merged (#968): no further runtime wiring is defined without the Owner-approved exit terms; it stays guarded.
- Deployed-environment verification of the staging activation (needs a staging deploy, CL-05).
