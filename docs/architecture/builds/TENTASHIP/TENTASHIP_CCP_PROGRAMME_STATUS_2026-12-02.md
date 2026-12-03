# Tentaship CCP programme: status record (CCP-01 classification)

Date: 2026-12-02. Source of truth for this record: the Owner's pasted directive "TENTASHIP: COMPETITIVE CAPABILITY DEVELOPMENT EXECUTION" (the instruction file `TENTASHIP_CCP_CLAUDE_START_2026-12-01.md` was searched for and not found). Merged items are on `main`; nothing here has been deployed, migrated on a shared database, or activated.

## Standing restrictions (verbatim intent)

No production or staging deployment; no shared-database migration execution; no merge by the agent; no financial functionality; no change to approved subscription pricing; no customer data sharing; no real promotional delivery; no paid provider registration or activation; no competitor branding; no duplicate loyalty engine or authoritative ledger; no BRAND-01 implementation; Tentaship logo and palettes preserved; B2B governance and existing security architecture preserved.

## Classification

Identifiers follow the Owner's continuation directive (CCP-02 Guided Loyalty Programme Creation; CCP-03 Programme Types and Template Library; CCP-09 Business-to-Customer Communications; CCP-10 Marketing Automation Engine; CCP-11 Visual Automation Builder). An earlier version of this record mislabelled CCP-09, CCP-10 and CCP-11; it is corrected here. A development block is not redefined by whichever partial implementation exists.

Status vocabulary: NOT STARTED, PARTIALLY IMPLEMENTED, IMPLEMENTED, LOCALLY VERIFIED, HOSTED CI VERIFIED, MERGE-READY, MERGED, DEPLOYED, ACTIVATED. Last refreshed 2026-12-03 (CONT-24) on main after #718 merged. Merged: #702 to #714, #716, #717, #718 (the Owner merges; #715 landed on a dead stacked base and was replaced by #717). Open, draft, awaiting hosted CI or Owner merge: #719 (CONT-14 automation event producers), #720 (CONT-15 builder parity), #721 (CONT-17 integrations connection state, migration 0129), #722 (CONT-19 entitlement enforcement, flag off), #723 (CONT-21 sandbox database isolation). Heads and CI state are recorded on each PR.

| ID | Capability | What exists | Status | PR |
|---|---|---|---|---|
| CCP-01 | Programme reconciliation | this record | PARTIALLY IMPLEMENTED (instruction file not found) | this PR |
| CCP-02 | Guided Loyalty Programme Creation | existing LPC programme UI plus template starter cards and template-to-draft API | MERGED | #697 |
| CCP-03 | Programme Types and Template Library | pure template library (3 templates on existing engines), draft-from-template API and UI | MERGED (logic, API, UI) | #691, #697 |
| CCP-04 | Card design | pure model, table (0123), service and gated routes, asset registry (0124) and publish gate, preview endpoint, web designer; no image upload (no storage bound) | MERGED (model, service, routes, asset gate, designer UI); no image upload (no storage bound) | #680, #686, #693, #694, #695, #696 |
| CCP-05 | Wallet | neutral pass descriptor, synthetic provider, Apple/Google synthetic adapters | MERGED (synthetic only); no live certificates | #706, #709 |
| CCP-06 | CRM directory | tenant-scoped read model, own flag, web page | MERGED | #698 |
| CCP-07 | RFM engine | pure engine, persistence (0125), evaluation service, gated routes, segments dashboard | MERGED | #678, #699, #707 |
| CCP-08 | Promotions | pure definitions, stateless dry-run preview, explicit stacking config and conflict detection; no persistence or award path (overlay policy unapproved) | MERGED (preview and stacking logic); award path NOT STARTED, needs Owner overlay policy | #703, #711 |
| CCP-09 | Business-to-Customer Communications | pure delivery gate only; no templates, campaigns, audience, scheduling, provider or UI | MERGED (campaigns, consent, suppression, synthetic delivery, migration 0127, flag off); no UI, no real provider, entitlement mapping unapproved so delivery fails closed | #681, #708 |
| CCP-10 | Marketing Automation Engine | runtime (0126), synthetic executor, flag off; purchase event producers and sweep in review | MERGED (runtime); event producers IMPLEMENTED, hosted CI pending (#719); no real executors | #679, #702, #719 |
| CCP-11 | Visual Automation Builder | web builder over the automation API (14 step kinds, lifecycle controls, 4 locales); API/builder allowlist parity test in review | MERGED; parity test IMPLEMENTED, CI pending (#720); logic parity only, no pixel review | #704, #720 |
| CCP-12 | Cashier scanner | pure scan-flow state machine; no integration | MERGED (logic); integration design delivered, no kiosk terminal identity yet | #687, #705 |
| CCP-13 | Kiosk | pure kiosk-flow state machine; terminal persistence, registration, revocation, restricted check-in (0128, flag off) | MERGED; no kiosk customer-facing screens yet | #692, #705, #710 |
| CCP-14 | Integrations centre | pure registry; sandbox connection state (0129, flag off, no live provider) in review | MERGED (registry); connection state IMPLEMENTED, CI pending (#721); no management page | #688, #721 |
| CCP-15 | Analytics | pure privacy aggregate; loyalty analytics API (flag off, min cell size 5) and dashboard page | MERGED (API and page) | #689, #714, #717 |
| CCP-16 | Entitlements | pure plan gate, B2B ungated, no pricing; enforcement middleware (flag off, fail closed) in review | MERGED (logic); enforcement IMPLEMENTED, CI pending (#722); plan-to-feature mapping unapproved | #682, #722 |
| CCP-17 | Sandbox | service-boundary guard; database-boundary guard (loopback, sandbox_ names only) and disposable local DB script in review | MERGED (service boundary); database isolation IMPLEMENTED, CI pending (#723); no hosted sandbox database | #684, #723 |
| CCP-18 | KWD precision and formatting | exact display on top of existing exact-decimal helpers | MERGED (logic only) | #683 |
| CCP-19 | Security acceptance | purity guardrail, flag-matrix acceptance with flag-on forged-caller cases, cross-tenant integration test | MERGED (service-level cross-tenant coverage; no HTTP session fixture) | #690, #706, #716, #718 |
| CCP-20 | Integration | asset-store contract, synthetic store, R2 adapter without live bucket, acceptance tests | MERGED (no bucket provisioned) | #706, #709 |

"MERGED (logic only)" means the pure module and its unit tests are on `main`; it has no route, table, migration or screen, and is not reachable by any user.

## Hosted CI evidence

Each merged PR passed the required `Typecheck & Test` check on its final head before the Owner merged it: #678 6008048, #679 cf59860, #680 b4624cd, #681 c186157, #682 d5cbd46, #683 d07952d, #684 658a0c3. Later merges (#686 to #695) are recorded in their own PRs.

## Release and migration prerequisites (unchanged)

- Migration journal on `main` ends at 0128 (CCP: 0123 `loyalty_card_designs`, 0124 `business_assets`, 0125 `business_rfm_configs`, 0126 automation runtime, 0127 communications runtime, 0128 `kiosk_terminals`). #721 adds 0129 `integration_connections` (open). Production and staging ledgers were at 0109 when last verified; 0110 to 0129 are applied to no shared database. Rollback evidence for each is under `docs/architecture/builds/TENTASHIP/rollback/`.
- Every remaining capability that needs a table needs a migration numbered after the last one, the runtime-role manifest and customer-data inventory entries, and a governance update, and requires the Owner's instruction before any execution.
- Feature flags for new randomized-reward, badge and sponsored-drop functionality stay disabled by default.

## Owner decisions still open

1. Whether the migration-backed CCP groups proceed as authored-but-unexecuted migrations (the directive authorizes development; execution stays reserved).
2. Staging-first release of migrations 0110 to 0128 (and 0129 once #721 merges); requires an explicit, environment-named Owner instruction.
4. Plan-to-channel entitlement mapping and message limits for communications (delivery fails closed until approved); promotions overlay policy (award precedence is never silent; stacking is explicit per pair); real storage and wallet providers; sandbox database isolation infrastructure.
3. Cashier Worker deploy-or-skip, overlay policy, spelling, re-onboarding, backups, password rotation (carried from earlier rulings).

## CONT-11 to CONT-24 matrix (2026-12-03)

| Block | Scope | Status | PR |
|---|---|---|---|
| CONT-11 | RFM dashboard | MERGED | #707 |
| CONT-12 | Communications runtime | MERGED (API, 0127, flag off); business-facing UI NOT STARTED | #708 |
| CONT-13 | Promotions | MERGED (stacking logic); persistence and award path NOT STARTED (Owner policy) | #711 |
| CONT-14 | Automation event producers and sweep | IMPLEMENTED, hosted CI pending | #719 |
| CONT-15 | Builder/API parity | IMPLEMENTED, hosted CI pending | #720 |
| CONT-16 | Kiosk terminals | MERGED (0128, flag off) | #710 |
| CONT-17 | Integrations connection state | IMPLEMENTED, CI re-running after a credential-scan fix | #721 |
| CONT-18 | Loyalty analytics | MERGED (API #714, page #717) | #714, #717 |
| CONT-19 | Entitlement enforcement | IMPLEMENTED, hosted CI pending | #722 |
| CONT-20 | R2 and wallet adapters | MERGED (synthetic, no live bucket or certificates) | #709 |
| CONT-21 | Sandbox database isolation | IMPLEMENTED, hosted CI pending | #723 |
| CONT-22 | Timezone and RTL review | NOT STARTED | n/a |
| CONT-23 | Security acceptance | MERGED | #716, #718 |
| CONT-24 | Final integration | this record plus the final report | this PR |

## Known limitations

CONT-14 re-reads a 30-minute window per sweep (a backlog above 500 per business would be missed; a persisted cursor needs a migration). CONT-15 is logic parity only. CONT-18 engagement counts return null and day ranges are UTC. CONT-23 cross-tenant coverage is service-level. Communications delivery and enforced features deny until the Owner approves the plan list.

## Activation and deployment

Nothing in this programme is deployed, migrated on a shared database or activated. Every new flag (`LOYALTY_ANALYTICS_ENABLED`, `INTEGRATIONS_ENABLED`, `ENTITLEMENT_ENFORCEMENT_ENABLED`, the communications, automation, kiosk, CRM, RFM and card flags) is unset and fails closed. `TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED` and `NETWORK_FEED_ENABLED` are untouched.

## CCP-FINAL addendum (2026-12-03, development only)

Status vocabulary: NOT STARTED / PARTIALLY IMPLEMENTED / IMPLEMENTED / LOCALLY VERIFIED / HOSTED CI VERIFIED / MERGE-READY / MERGED. No PR below is merged, deployed or activated; no shared database was touched. New migrations 0130 to 0132 are authored and unexecuted.

| Block | What now exists | Status | PR (head at last check) |
|---|---|---|---|
| FINAL-01 automation ingest reliability | durable per-business checkpoint (0130), stable cursor, bounded batches, backlog continuation, lease and backoff, idempotent capture, stalled-state evidence; integration-tested over 500 events, interruption, duplicates, late events, concurrent sweeps | HOSTED CI VERIFIED (6771cd68) | #725 |
| FINAL-02 promotions runtime | promotions and award tables (0131), create/activate/pause/end/list/awards routes, deduplicated award key, budget and per-customer limits, expiry, reversal compatibility | HOSTED CI VERIFIED (28608424). Award attribution refuses under the production policy (no approved overlay policy), does not credit the ledger and is not yet hooked into the live purchase and reversal flows | #726 |
| FINAL-03 communications business UI | draft, audience (all members or RFM segment), preview, gate-based recipient estimate, frequency policy, schedule in business timezone, synthetic run, cancel, delivery and block-reason history | LOCALLY VERIFIED, hosted CI pending (5eff6581). Programme filter not built (needs a schema change). Real delivery still refused: no approved plan mapping | #729 |
| FINAL-04 kiosk terminal screen | `/kiosk` pairing, scanning, processing, success and rejection, 12 h session expiry, revocation (401) handling, same-origin relay; records a visit only | LOCALLY VERIFIED incl. Chromium acceptance (pairing, expiry, reload, Arabic RTL, 390 px, no raw keys); hosted CI pending (e84ff540). Camera scan end to end on a real device NOT run | #730 |
| FINAL-05 integrations management | catalogue, state, credential reference name only, health, append-only history (0132), synthetic test, disable and disconnect with confirmation | LOCALLY VERIFIED, hosted CI pending (9d9ac6cc) | #728 |
| FINAL-06 analytics windows | business-timezone day windows (DST-safe), engagement counts reported unavailable rather than invented | LOCALLY VERIFIED, hosted CI pending (d170ea23; earlier head a352d118 passed) | #727 |
| FINAL-07 internationalization | parity of keys and ICU arguments across en/ar/es/fr for every message file; KWD three decimals; business-timezone dates; RTL | LOCALLY VERIFIED (tests only, nothing needed fixing), hosted CI pending (a809e5a1) | #731 |
| FINAL-08 acceptance | found by running the app: Kiosks, Segments and Analytics showed raw message keys (namespaces missing the `loyalty.` prefix). Fixed, with a guard that resolves every namespace against the real loaded messages. Disposable-PostgreSQL integration suites exist per block (tenant isolation, dedupe, backlog, consent, kiosk, credential isolation) | LOCALLY VERIFIED, hosted CI pending (a75f4f8f) | #733 |
| FINAL-09 integration | this record | updated after real implementation and validation only | this PR |

Remaining operational gaps: promotion award attribution under an approved policy and its hook into purchase and reversal; communications programme filter; kiosk camera acceptance on a real device; full HTTP session fixtures for the new routes (coverage is service and database level); QR scan counts (not recorded, shown as unavailable). Merging the open UI PRs in sequence will conflict on the shared sub-navigation and `loyalty.json` (each adds a link and a namespace); keep both sides.

Decisions that remain the Owner's: plan-to-feature mapping and message limits, promotion overlay and stacking policy, live storage and wallet providers, cashier Worker deploy-or-skip, paid-provider activation, staging release of migrations 0110 to 0132, privacy minimum cell size.
