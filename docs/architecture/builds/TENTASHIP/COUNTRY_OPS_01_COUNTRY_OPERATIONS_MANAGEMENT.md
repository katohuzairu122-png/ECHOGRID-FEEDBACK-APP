# TENTASHIP-COUNTRY-OPS-01 — Country Operations Management

Date: 2026-12-29  
Status: design registered; source inventory verified on main `edc54e1e319299d45ea9d1a28939f6fe1e8ceee7`; runtime, tests, migrations, deployment and activation not started.  
Scope: Tentaship Loyalty (Echo Grid successor). Tentaship Digital Commerce is a separate repository/product; no integration, changes or shared data ownership are implied by this workstream.

## 1. Owner intent

One US legal company (INFINICUS LLC), one central platform and selectively governed country markets. The founder retains executive control. A country may be considered for remote operation, local representation or a local legal subsidiary, independently of software availability. Free initial onboarding is a commercial policy, not a finding that local laws, tax registration, privacy, sanctions or regulatory obligations disappear.

This design is a development foundation, not legal or tax advice, a country clearance, or a public launch decision. Country-specific legal obligations must be evaluated against actual activities and applicable current law with qualified advisers. No country is approved by this document.

## 2. Existing assets and gaps (source inventory)

| Existing evidence | Reuse / gap |
|---|---|
| `apps/web/src/lib/countries.ts` | ISO country selector; display names localized with Intl. A selector is NOT a list of permitted operating markets. |
| `apps/api/src/db/schema/businesses.ts` | Default locale, currency, timezone; do not infer jurisdiction from these preferences. |
| `apps/api/src/db/schema/business-profiles.ts` | Revision locations include countryCode and region; public profile addresses can be edited, are not automatically a verified legal operating country. |
| `apps/api/src/db/schema/customers.ts` | Platform-wide customer identity and preferred locale. Do not split existing account identity by country or equate language to residence. |
| `apps/web/src/lib/platform-console.ts` and PCC-01 capability matrix | Single Platform Control Console; Configuration workspace for country settings, Governance for compliance review links, no parallel navigation. Registry never grants authority. |
| `apps/api/src/platform/platform-permissions.ts`, `apps/api/src/db/schema/platform-staff-grants.ts` | Existing named permissions and verified platform-owner mechanism. A compliance role alone must not activate a country. |
| `apps/api/src/platform/audit-log.routes.ts`, `apps/api/src/middleware/audit.ts` | Integrate with existing audit mechanisms; do not expose private platform or tenant records. |

No country-specific operating-policy source of truth was identified in the paths examined. This is not a full route-by-route control audit. R02 must verify actual onboarding paths, all country-dependent operations and state before proposing enforcement.

## 3. Proposed country lifecycle

| State | Meaning |
|---|---|
| unassessed | No market-specific approval; research only. |
| preparation | Configuration under preparation; no new market permissions asserted. |
| pilot | Explicitly approved limited pilot features and audience under a versioned policy. |
| active | Explicitly approved ongoing market operation under a versioned policy. |
| restricted | Selected operations blocked or limited; specify allowed operations and remediation. |
| suspended | New affected activity denied, except explicitly approved safety/account-support paths; preserve historical records and obligations. |

Transitions are previewed, validated and committed server-side by the verified platform owner. Reasons, effective times, version/impact digest, actor and prior/new policy must be recorded. A failed or stale approval cannot change enforcement. Emergency restriction is separately auditable and cannot confer power to activate or widen a market. Revise before republishing. No automatic activation based on a translated interface, currency, IP address, merchant availability or elapsed time.

Country-level permissions apply to specific activities, not every visitor. A country policy is not a visa/registration/license or an entity's tax registration. Free, pilot and paid onboarding are separate decisions.

## 4. Proposed canonical entities

Names below are conceptual; R02 must reconcile with existing schema and migration governance before final naming:
- `market_registry`: ISO alpha-2 code, lifecycle, controlling entity reference, active immutable policy ID, timestamps.
- `market_policy_versions`: permitted capabilities (public browse, customer signup, new business onboarding, new programme creation/activation, paid subscriptions, campaigns, optional financial features), locale/currency preferences, effective date, review state, operational constraints, reference/evidence IDs. No tax calculations or inferred legal rates in MVP.
- `market_compliance_reviews`: applicability, evidence/source, reviewer, owner decision, review/expiry date for category-specific requirements: local qualification, tax, data protection, sanctions, consumer/advertising, contracts, payment/licensing, local representation; unknown is not pass.
- `market_policy_events`: append-only version/transition/audit linkage, reason, idempotency key, actor/time and previous/new status.
- `merchant_market_assignment`: verified merchant operating jurisdiction(s) and source/provenance, distinct from public address and currency. Model location/branch attribution only after existing profile/branch identities are verified; no silent backfill.

Customer accounts remain global. Customer country information must be collected only when required, with appropriate notice and purpose; do not annex customer identity or change a membership's balances based on location. Geographic signals alone cannot prove jurisdiction. Existing business/merchant data and real obligations must be preserved.

## 5. Enforcement and owner control

Single server-side policy resolver; no client assertions, IP-only blocks, or UI-only controls. Reuse verified owner authority, scoped read/compliance grants, existing audit log, transactional locks, idempotency and any established step-up/MFA facilities. Country representatives are not owners, and any later country-scoped delegation requires a separate design with deny-by-default authorization.

Development signal: proposed `COUNTRY_OPERATIONS_ENABLED` is independent, default off in every environment. No activation in this workstream. When off, preserve current behavior. When enabled in a separately authorized controlled environment, first operate in read-only shadow mode for impact measurement without new restrictions. Any enforced mode must be separately authorized and require a complete assignment/impact reconciliation: missing/unresolved market, stale policy and invalid capability changes fail closed for newly governed operations; do not retroactively sever existing access or financial obligations. Existing support, deletion, account recovery, earned reward/history access and regulated remediation must have explicit continuity policy before changing any live rule. Restriction/suspension cannot automatically delete users, erase balances or revoke already-earned redemptions.

No custody, payouts, cash-equivalent transfers, settlement, cross-business redemption or payment processing is unlocked by market approval. Existing merchant-funded rewards, Community Points separation, financial gates and feature controls remain authoritative. Paid subscriptions require independent approved payment, legal/tax and product controls. Local currency preferences are formatting/defaults, not conversion or tax claims.

US federal sanctions and applicable country restrictions must be evaluated before targeted launch; no generic country clearance inferred from code. Preserve privacy and tenant isolation. Public browsing vs signup vs merchant onboarding must be separately configurable. Provide non-sensitive rejection reason codes and safe UI copy; do not expose compliance evidence publicly.

## 6. Platform Console workspace

Proposed route: `/platform/country-operations` within the existing Configuration department; links to Governance for review only.
- Country index: code, status, mode (remote / representative / subsidiary), approved activities, review date; real counts only when supported by scoped endpoints.
- Country detail: Summary, Capabilities, Compliance, Operational defaults, Representatives (metadata only), History.
- New country: sequential single-decision dialog/sheet, save draft, review evidence, preview impact, owner approval. No unrestricted inline toggles for activation.
- Use existing shared design system, contextual header, permission-filtered Menu, RTL and long-label support; mobile and desktop acceptance. Keep new wording short.
- Start with a proposed US, Uganda and Kuwait research queue, with no assertion that any is legally cleared; seed only inactive/unassessed data if later explicitly approved. No country restriction on existing production during design.

## 7. Ordered implementation roadmap

| Block | Output | Acceptance |
|---|---|---|
| COUNTRY-OPS-01 | Design and existing source inventory | Registered draft; no runtime changes. |
| COUNTRY-OPS-02 | Full onboarding/API/taxonomy audit; determine canonical entity and data provenance | Route matrix incl. legacy flows; document current behavior and existing participants; no production writes. |
| COUNTRY-OPS-03 | Policy schema/migration, immutable revisions, audit, resolver | Disposable PostgreSQL only; migration journal/snapshot; validation, rollback and concurrent approval tests; all flags off. |
| COUNTRY-OPS-04 | Owner-only preview, publish/restrict API, read/scoped role access | HTTP authorization matrix, no impersonation, stale digest/replay denied, audited transaction, step-up appropriate to existing capabilities. |
| COUNTRY-OPS-05 | Platform Control Console country workspace; draft/review and history | Shared registry, no widened access, accessibility, mobile/desktop, RTL and meaningful empty states. |
| COUNTRY-OPS-06 | Market assignment/affected-route integration and shadow report | Verify every controlled path; no UI bypass, unknown jurisdiction handling, no tenant leakage, legacy account/ledger continuity, non-financial pilot gates. |
| COUNTRY-OPS-07 | Isolated E2E and release evidence, owner country-entry checklist | Unit/integration/browser tests, hosted CI, rollback plan, no migration or deployment to shared environments without explicit owner permission. |
| COUNTRY-OPS-08 | Owner-approved staging then individually authorized pilot market | Separate legal readiness findings, apply migration/deploy only after authorization, no automatic public rollout or financial activation. |

## 8. Test and release boundaries

Acceptance must cover strict ISO normalization, expired policy and unavailable evidence, valid/invalid transitions, authorization + fresh database grants, concurrency and duplicate request idempotency, audit events, administrative scopes, old identities and legacy businesses, country ambiguity, owner preview vs server outcomes, feature-off parity, new-operation deny behavior only after separate enforcement authorization, accessible UI and translations. Verify real PostgreSQL locally or CI without shared DB writes, and all existing tests. Never disable existing checks to pass CI. Follow `docs/MIGRATION-GOVERNANCE.md`, PCC and CLAUDE.md.

No new migration, runtime implementation, deployment, market activation, banking, payments, legal certification or customer onboarding was performed in COUNTRY-OPS-01. The owner retains all final release authority. 
