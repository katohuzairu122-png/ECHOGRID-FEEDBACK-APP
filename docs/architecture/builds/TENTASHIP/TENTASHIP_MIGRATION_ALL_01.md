# TENTASHIP-MIGRATION-ALL-01 — Consolidated migration, feature reconciliation and release readiness

Status: PREFLIGHT COMPLETE; STAGING AND PRODUCTION MIGRATION NOT EXECUTED (the governed staging dispatch was blocked by the session's permission control and is awaiting an explicit allow or an Owner-run dispatch). No production or staging database was written to in this operation.

Evidence date: 2026-12-26. Everything below that says "verified" was observed in this session; everything else is stated as an inference.

## 1. Revalidated preflight (observed, not carried over)

| Item | Observed value |
|---|---|
| GitHub main | `fcb4802fbe0f0f2677a4f7b8168a7affdb150bc9` (merge of PR 1051); no open pull requests |
| Repository journal | 209 entries, idx 0-208, last `0208_customer_notification_categories` |
| Production Neon `echo-grid-production` (`divine-voice-54333763`) | `drizzle.__drizzle_migrations` = 208 rows; newest folder timestamp 1798165736704 = journal entry 0207 |
| Staging Neon `echo-grid-staging` (`lucky-glitter-47218268`) | 208 rows; newest folder timestamp 1798165736704 = journal entry 0207 |
| Pending | exactly one: 0208 (journal timestamp 1798225198422) |
| Production recovery snapshot | `snap-bitter-leaf-atecgw60` "pre-0208-notification-categories-prod-2026-12-26", created 2026-12-26T04:17:29Z, manual, present |
| Workflows | `migrate-staging.yml` (environment `staging`, phrase `MIGRATE_STAGING`, expected commit must equal main HEAD), `migrate-production.yml` (environment `production`, protected) |

Not verifiable from this session: SQL hash equality of the 208 applied rows (the workflow's `db:verify:production` step does this with the database secret), the runtime-role grants on live databases, and the protected-environment reviewer settings. They are checked by the governed workflows and are listed as open verification items.

## 2. B. Migration reconciliation ledger

| Range | Count | Production | Staging | Notes |
|---|---|---|---|---|
| 0000-0207 | 208 | applied (verified by row count and newest timestamp) | applied (same) | hash-level equality not re-proven here |
| 0208 `customer_notification_categories` | 1 | PENDING | PENDING | additive: one new table, CHECK on ten keys, cascade with `customers`, no backfill (no row means OFF); runtime-role manifest entry present (INSERT, SELECT, UPDATE); passed PG16 and PG18 clean replay in hosted CI (PR 1049, 1050, 1051) |

Blocked or superseded migrations: none found in the journal. Open pull requests affecting schema: none (zero open PRs). Unmerged development: none on main's history; branch heads for earlier GCLAP blocks are already merged.

Safe-to-apply assessment for 0208: additive only, code that reads it is already on main and deployed code that does not know the table is unaffected. Application of 0208 does not change behaviour by itself: optional notification categories default to OFF, and marketing delivery that needs a category choice stays closed until a customer opts in. Deploying the application release that reads the table is a separate, separately approved step (schema migration is not deployment).

## 3. Execution state

1. Staging migrate dispatch (`migrate-staging.yml`, expected commit `fcb4802f...`, phrase `MIGRATE_STAGING`): NOT STARTED, blocked by the session permission control.
2. Staging verification: NOT STARTED.
3. Production migrate (`migrate-production.yml`): NOT STARTED; it additionally needs the protected `production` environment approval and the Owner's production phrase, and is sequenced after staging verification.

## 4. A/C/D. Master feature inventory, preservation and readiness (classification from repository scan)

Method: directories under `apps/api/src`, routes under `apps/web/src/app`, production `[vars]` activation controls, the TENTASHIP docs and the follow-up register. Classes: 1 operational, 2 implemented-disabled, 3 partial, 4 developed-unmerged, 5 planned, 6 deprecated, 7 blocked. "Tests" means test files exist in the repository; per-feature acceptance was not re-run in this operation (the last full run of main CI was green for PR 1051).

| Feature | Class | Source | Activation state | Notes / remaining |
|---|---|---|---|---|
| Global customer identity, email and phone auth, recovery | 1 | `customer-auth`, `customer-account`, `customer-email-auth` | `CUSTOMER_EMAIL_AUTH_ENABLED` true, `CUSTOMER_RECOVERY_ENABLED` true | merge execution governed (identity-links / identity merge hardening 0207) |
| Account continuity, linked accounts, switching both directions | 1 | `identity-links`, linked-accounts card, business settings | on | re-authenticating switch; PDF page 07 wording refinements open |
| Customer QR and cashier recognition | 1 | `qr`, `cashier-scan`, `cashier-sessions` | on | QR alone grants nothing (cashier authenticates, scopes to business, consent) |
| Enrollment and service authorization | 1 | `consent`, `visits`, `cashier-activity` | on | three separate approval states (PDF page 03); acceptance coverage exists |
| Loyalty programmes, points, stamps, rewards, coupons, redemption | 1 | `loyalty`, `wallet`, `money` | on | balances business-owned; historical liabilities preserved |
| Customer memberships and business dashboards, roles | 1 | `businesses`, `team`, `rbac`, `entitlements` | `ENTITLEMENT_ENFORCEMENT_ENABLED` true | |
| Branch and multi-business management | 1 | `branches`, business switcher | on | |
| Cashier and kiosk | 1 | `cashier-accounts`, `kiosk`, `kiosk-terminal` | `KIOSK_ENABLED` true | |
| Community membership (voluntary) | 1 | `community` | join, rejoin, restore, clearance true | Points issuance withdrawn; Points card removed from active page (PR 1051); historical ledger kept |
| Community feed and moderation | 1 (flag on) | `network` | `NETWORK_FEED_ENABLED` true | |
| Official direct publication | FLAG ANOMALY | `network`, MEDIA-01 | `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` = true in `wrangler.toml` | project rules and HFR-11 say direct publication stays off unless the Owner activated it; the OD-38 note records an owner-authorized activation of every control on 2026-12-04. Confirm with the Owner; no change made here |
| Tentaship Shuffle (discovery) | 2 | `shuffle`, `shuffle-discovery` | `TENTASHIP_SHUFFLE_ENABLED` false; discovery preference flag true | discovery, not a lottery; no paid prizes |
| Tentaship Drops | 2 / 7 | `drops`, `sponsors` | `TENTASHIP_DROPS_ENABLED` false | transactional claims blocked until reservation safeguards pass |
| Tentaship Badges (Tentaward) | 2 | `tentaship-badges` | `TENTASHIP_BADGES_ENABLED` false | no financial liability may be created; customer discovery card shows "Not available yet" |
| Campaign pool, promotions | 1 | `campaigns`, `communications` | `COMMUNICATIONS_ENABLED`, `LOYALTY_PROMOTIONS_ENABLED` true | marketing gated by consent and (from 0208) the customer's category choice |
| Surveys (seven formats) | 1 | `surveys`, `feedback` | on | no customer-facing sender for the Surveys notification category yet |
| Customer and business messaging | 1 | `messaging` | on | |
| Notification categories and enforcement | 3 | `notifications` | enforced at 3 senders in code | 0208 pending in live databases; seven categories store-only (no sender) |
| Segmentation and customer intelligence | 1 | `customer-intelligence`, `analytics`, `CRM_DIRECTORY` | true | |
| Business discovery and B2B directory | 1 | `b2b` | `B2B_CATALOGUE_ENABLED`, `B2B_INQUIRIES_ENABLED` true | |
| Feedback forms and analytics | 1 | `feedback`, `analytics`, `sentiment` | on | |
| Onboarding and guided tutorials | 1 / 3 | `guidance`, guidance components | on | registration landing on My QR with first-run guide deferred |
| Customer devices, sessions and security | 3 | `customer-auth` sessions | on | read-only Devices list added (PR 1051); revoke-from-list not built; session lifecycle router noted as unmounted in development composition |
| Platform administration and governance | 1 | `platform`, `governance`, `release`, `legal` | on | |
| Localisation, PWA, accessibility | 3 | `translation`, `i18n`, manifest | `TRANSLATION_GOVERNANCE_ENABLED` true | 12 draft locales machine-translated and unreviewed, not activated; GCLAP visual acceptance open |
| Audit trails, identity reconciliation, historical liabilities | 1 | `audit_log`, `orphan-settlement`, `partner-credits` | on | |
| Billing, entitlements, partner continuity | 1 | `billing`, `partner-continuity` | on | |
| Integrations centre, assets, card designs, automation | 1 | `integrations-centre`, `assets`, `automation` | on | |
| Customer deletion, legacy upgrade, appeals | 1 | `customer-data`, appeals | on | |
| Quality reports | 1 | `quality` | on | |
| Community Points issuance | 6 (withdrawn) | historical ledger only | not issuing | balances and liabilities preserved |
| Legacy prize-based Shuffle | 6 (retired) | n/a | retired | must not be reactivated |
| Excluded from this repository | n/a | Tentaship Digital Commerce, Project Zero, ACG, JARVIS | not migrated here | |

Preservation evidence: the table maps each module to its source directory in `main`; no module directory was removed by the GCLAP merges (PR 1048-1051 only added files, removed `profile-tabs` and the Community Points card). The deleted `profile-tabs` component was superseded by the Account list. A full per-feature matrix with database dependencies, API routes and acceptance-test file per feature (the directive's 12 fields) is NOT produced in this document and remains open work (see section 6).

## 5. Activation policy check (observed in code and configuration)

- Community Points issuance: withdrawn; Points card removed from the active Community page.
- Marketing: requires business consent and the customer's category choice (default off).
- QR: identification only; grants nothing without cashier authentication and consent.
- Drops, Shuffle, Badges controls: `false` in production variables.
- Direct official publication: control is `true` in the checked-in production variables (see anomaly above).
- Migration 0208 introduces no activation.

## 6. E. Outstanding development roadmap

1. Apply 0208: staging, verify, then production through the governed workflows (this operation).
2. Full per-feature preservation matrix (12 fields per feature), scripted from route and flag registries.
3. GCLAP visual acceptance: QR home wording, Community page density, sub-page header titles, side-by-side comparison with the PDF.
4. Senders for reward reminders, surveys, announcements, advertisements, business promotions; wire category enforcement when each exists.
5. Drops: reservation safeguards before any transactional activation. Badges: approved liability model. Shuffle: keep discovery only.
6. Devices: revoke and sign out other sessions.
7. Review of the 12 machine-drafted locales.
8. Confirm the `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` decision with the Owner.

## 7. Remaining approvals

- Staging migration dispatch (allow the blocked action, or dispatch `migrate-staging.yml` with commit `fcb4802fbe0f0f2677a4f7b8168a7affdb150bc9` and phrase `MIGRATE_STAGING`).
- Production migration: protected `production` environment approval, phrase `MIGRATE_PRODUCTION`, after staging verification.
- Application deployment of the release that uses 0208: separate approval.
