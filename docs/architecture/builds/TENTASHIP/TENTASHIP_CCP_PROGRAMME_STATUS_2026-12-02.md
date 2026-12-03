# Tentaship CCP programme: status record (CCP-01 classification)

Date: 2026-12-02. Source of truth for this record: the Owner's pasted directive "TENTASHIP: COMPETITIVE CAPABILITY DEVELOPMENT EXECUTION" (the instruction file `TENTASHIP_CCP_CLAUDE_START_2026-12-01.md` was searched for and not found). Merged items are on `main`; nothing here has been deployed, migrated on a shared database, or activated.

## Standing restrictions (verbatim intent)

No production or staging deployment; no shared-database migration execution; no merge by the agent; no financial functionality; no change to approved subscription pricing; no customer data sharing; no real promotional delivery; no paid provider registration or activation; no competitor branding; no duplicate loyalty engine or authoritative ledger; no BRAND-01 implementation; Tentaship logo and palettes preserved; B2B governance and existing security architecture preserved.

## Classification

Identifiers follow the Owner's continuation directive (CCP-02 Guided Loyalty Programme Creation; CCP-03 Programme Types and Template Library; CCP-09 Business-to-Customer Communications; CCP-10 Marketing Automation Engine; CCP-11 Visual Automation Builder). An earlier version of this record mislabelled CCP-09, CCP-10 and CCP-11; it is corrected here. A development block is not redefined by whichever partial implementation exists.

Status vocabulary: NOT STARTED, PARTIALLY IMPLEMENTED, IMPLEMENTED, LOCALLY VERIFIED, HOSTED CI VERIFIED, MERGE-READY, MERGED, DEPLOYED, ACTIVATED. Last refreshed after PR #708 merged (main c23e31e). Merged since the previous refresh: #703, #704, #705, #706, #708. Open PRs: #707 (RFM UI), #709 (R2 adapter, wallet adapters), #710 (kiosk, migration 0128), #711 (promotion stacking); their exact heads and CI state are recorded in the final report and on each PR.

| ID | Capability | What exists | Status | PR |
|---|---|---|---|---|
| CCP-01 | Programme reconciliation | this record | PARTIALLY IMPLEMENTED (instruction file not found) | this PR |
| CCP-02 | Guided Loyalty Programme Creation | existing LPC programme UI plus template starter cards and template-to-draft API | MERGED | #697 |
| CCP-03 | Programme Types and Template Library | pure template library (3 templates on existing engines), draft-from-template API and UI | MERGED (logic, API, UI) | #691, #697 |
| CCP-04 | Card design | pure model, table (0123), service and gated routes, asset registry (0124) and publish gate, preview endpoint, web designer; no image upload (no storage bound) | MERGED (model, service, routes, asset gate, designer UI); no image upload (no storage bound) | #680, #686, #693, #694, #695, #696 |
| CCP-05 | Wallet | provider-independent neutral pass descriptor and synthetic provider; no Apple/Google adapter (certificates needed) | MERGED (neutral descriptor, synthetic provider); Apple/Google synthetic adapters in review, no live certificates | #706, #709 |
| CCP-06 | CRM directory | tenant-scoped read model, own flag, web page | MERGED | #698 |
| CCP-07 | RFM engine | pure engine merged; configuration persistence (0125), evaluation service, gated routes | MERGED (logic, persistence 0125, API); segments dashboard UI in review | #678, #699, #707 |
| CCP-08 | Promotions | pure definitions and stateless dry-run preview on the existing overlay engine; no persistence or awarding (overlay policy unapproved) | MERGED (stateless dry-run preview); explicit stacking config and conflict detection in review (pure, no award path, overlay policy still unapproved) | #703, #711 |
| CCP-09 | Business-to-Customer Communications | pure delivery gate only; no templates, campaigns, audience, scheduling, provider or UI | MERGED (campaigns, consent, suppression, synthetic delivery, migration 0127, flag off); no UI, no real provider, entitlement mapping unapproved so delivery fails closed | #681, #708 |
| CCP-10 | Marketing Automation Engine | pure workflow definition, loop detection, synthetic preview; no runner | MERGED (runtime, 0126, synthetic executor, flag off); no event producers or real executors | #679, #702 |
| CCP-11 | Visual Automation Builder | web builder over the automation API (14 step kinds, lifecycle controls, 4 locales) | MERGED | #704 |
| CCP-12 | Cashier scanner | pure scan-flow state machine; no integration | MERGED (logic); integration design delivered, no kiosk terminal identity yet | #687, #705 |
| CCP-13 | Kiosk | pure kiosk-flow state machine; no integration | MERGED (logic); Option A approved by the Owner: terminal persistence, registration, revocation and restricted check-in in review (migration 0128, flag off); no kiosk screens yet | #692, #705, #710 |
| CCP-14 | Integrations centre | pure registry | MERGED (logic only) | #688 |
| CCP-15 | Analytics | pure privacy aggregate | MERGED (logic only) | #689 |
| CCP-16 | Entitlements | pure plan gate, B2B participation ungated, no pricing | MERGED (logic only) | #682 |
| CCP-17 | Sandbox | service-boundary guard only; database-boundary isolation NOT built | PARTIALLY IMPLEMENTED (service boundary; database isolation needs separate DB infrastructure) | #684 |
| CCP-18 | KWD precision and formatting | exact display on top of existing exact-decimal helpers | MERGED (logic only) | #683 |
| CCP-19 | Security acceptance | purity guardrail test merged (#690); full acceptance not done | PARTIALLY IMPLEMENTED (purity guardrail plus flag-matrix acceptance test) | #690, #706 |
| CCP-20 | Integration | asset-store contract and synthetic store; acceptance tests | PARTIALLY IMPLEMENTED (asset-store contract merged; R2 adapter and upload routes in review, no bucket provisioned) | #706, #709 |

"MERGED (logic only)" means the pure module and its unit tests are on `main`; it has no route, table, migration or screen, and is not reachable by any user.

## Hosted CI evidence

Each merged PR passed the required `Typecheck & Test` check on its final head before the Owner merged it: #678 6008048, #679 cf59860, #680 b4624cd, #681 c186157, #682 d5cbd46, #683 d07952d, #684 658a0c3. Later merges (#686 to #695) are recorded in their own PRs.

## Release and migration prerequisites (unchanged)

- Migration journal on `main` ends at 0127 (CCP: 0123 `loyalty_card_designs`, 0124 `business_assets`, 0125 `business_rfm_configs`, 0126 automation runtime, 0127 communications runtime). #710 adds 0128 `kiosk_terminals`. Production and staging ledgers are at 0109; 0110 to 0127 are applied nowhere.
- Every remaining capability that needs a table needs a migration numbered after the last one, the runtime-role manifest and customer-data inventory entries, and a governance update, and requires the Owner's instruction before any execution.
- Feature flags for new randomized-reward, badge and sponsored-drop functionality stay disabled by default.

## Owner decisions still open

1. Whether the migration-backed CCP groups proceed as authored-but-unexecuted migrations (the directive authorizes development; execution stays reserved).
2. Staging-first release of migrations 0110 to 0127 (and 0128 once #710 merges).
4. Plan-to-channel entitlement mapping and message limits for communications (delivery fails closed until approved); promotions overlay policy (award precedence is never silent; stacking is explicit per pair); real storage and wallet providers; sandbox database isolation infrastructure.
3. Cashier Worker deploy-or-skip, overlay policy, spelling, re-onboarding, backups, password rotation (carried from earlier rulings).
