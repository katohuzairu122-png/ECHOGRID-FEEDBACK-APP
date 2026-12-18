# MASTER-06 — Feature activation and operational completeness

Status words (strict): implemented, tested. Nothing here is deployed or activated; configuration changes take effect only after a governed staging deploy.

## Method
Every `*_ENABLED` control read by `apps/api/src` and `apps/web/src` was compared with the committed Worker configs (basis: `CL02_CONTROL_INVENTORY.md`). Staging database state was read (read-only) on 2026-12-18: 186 migrations applied (through 0185); the repository carries 190 (0000–0189). Migrations 0186–0189 are NOT on staging.

## Activated by this block (staging vars only; production unchanged)
| Control | Worker(s) | Dependency check | Order requirement |
|---|---|---|---|
| `QUALITY_REPORTS_ENABLED` | API + web | tables 0179/0180 on staging; handling layer needs 0189 | migrate to 0189, then deploy |
| `TRANSLATION_GOVERNANCE_ENABLED` | API + web | 02E/02F tables precede 0185 (on staging) | none beyond deploy |
| `CUSTOMER_APPEALS_ENABLED` | API | appeals tables 0186–0188 NOT on staging | migrate to 0189, then deploy |
| `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` | API | 0177 on staging; non-prize; consent and eligibility still enforced | none beyond deploy |
Each is fail-closed (exact `"true"`), never replaces authentication or authorization, and is pinned by `master-06-staging-activation-scope.test.ts`. Rollback: remove the lines and redeploy staging.

## Deliberately kept off
| Control(s) | Reason |
|---|---|
| `TENTASHIP_BADGES/SHUFFLE/DROPS_ENABLED` | Retired prize-era functionality; `"false"` in both blocks (MASTER-03F); pinned by test. Non-prize Shuffle is `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` |
| `TRANSLATION_NOTICE_ENABLED` | Notice wording awaits Owner approval (02C) |
| `LEGAL_ACCEPTANCE_ENABLED`, `PRIVACY_CENTER_ENABLED`, `LOYALTY_JOIN_DISCLOSURE_ENABLED` | Enforce user acceptance of legal text; need published provisional legal documents on staging first (MASTER-12 step) so users are not blocked by missing text |
| `COMMUNITY_*` customer-facing (posts, reviews, interactions, following, media, discovery, direct publication, platform feedback), `B2B_CATALOGUE/INQUIRIES/TERMS_ACTIVATION`, `BUSINESS_AGREEMENT` | Depend on published Community/B2B/partner terms (fail-closed without them); legal documents are provisional and unpublished |
| `GOV_ENG_*`, `GOV_OPS_*` | Governance-engineering/operations evidence and live-support paths; synthetic/live variants need operator procedures |
| `LOYALTY_ACCOUNT_REPORTS`, `LOYALTY_REDEMPTION_SCHEDULE`, `STARTER_CAPACITY_ENFORCEMENT`, `NETWORK_OFFICIAL_ATTACHMENTS`, `COMMUNITY_POST_IMAGES`, `CUSTOMER_FLOAT_ANDROID` | Not verified end to end in this block; activating them blind would violate "verify dependencies before activation" |
| Payments, settlement, Stripe | No such control is enabled; none reactivated. Real financial activity and public onboarding remain unauthorized |

## Module inventory (existing code, not rebuilt)
Registration/authentication, business verification, branches, staff invitations and cashiers, loyalty programmes, QR identification, points, redemption, Community, messaging, Business Network, B2B, analytics, notifications and platform administration all exist and are mounted; production already has the OD-38 controls on. This block did not re-run each module end to end; that is MASTER-11 (comprehensive testing) and MASTER-12 (staging smoke tests).

## Not done
- No Cloudflare, Neon or workflow action was taken; nothing was deployed.
- No live readback of deployed control values (only committed config and one read-only migration count).
