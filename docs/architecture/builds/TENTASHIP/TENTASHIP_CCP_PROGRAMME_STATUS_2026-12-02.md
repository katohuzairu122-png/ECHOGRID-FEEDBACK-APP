# Tentaship CCP programme: status record (CCP-01 classification)

Date: 2026-12-02. Source of truth for this record: the Owner's pasted directive "TENTASHIP: COMPETITIVE CAPABILITY DEVELOPMENT EXECUTION" (the instruction file `TENTASHIP_CCP_CLAUDE_START_2026-12-01.md` was searched for and not found). Merged items are on `main`; nothing here has been deployed, migrated on a shared database, or activated.

## Standing restrictions (verbatim intent)

No production or staging deployment; no shared-database migration execution; no merge by the agent; no financial functionality; no change to approved subscription pricing; no customer data sharing; no real promotional delivery; no paid provider registration or activation; no competitor branding; no duplicate loyalty engine or authoritative ledger; no BRAND-01 implementation; Tentaship logo and palettes preserved; B2B governance and existing security architecture preserved.

## Classification

Status vocabulary: NOT STARTED, PARTIALLY IMPLEMENTED, IMPLEMENTED, LOCALLY VERIFIED, HOSTED CI VERIFIED, MERGED.

| ID | Capability | What exists | Status | PR |
|---|---|---|---|---|
| CCP-01 | Programme reconciliation | this record | PARTIALLY IMPLEMENTED (instruction file not found) | this PR |
| CCP-02 | Loyalty programme models | existing LPC foundation (tables, engines) | pre-existing, not changed | n/a |
| CCP-03 | Templates | none | NOT STARTED | n/a |
| CCP-04 | Card design | pure model: allowlisted visual keys, contrast, assets, publish gate. No persistence, API or UI | MERGED (logic only) | #680 |
| CCP-05 | Wallet | none | NOT STARTED | n/a |
| CCP-06 | CRM directory | none | NOT STARTED | n/a |
| CCP-07 | RFM engine | pure, configurable, exact money. No persistence, API or UI | MERGED (logic only) | #678 |
| CCP-08 | Promotions | none | NOT STARTED | n/a |
| CCP-09 | Delivery gate | consent, suppression, frequency cap, entitlement, volume. No sender | MERGED (logic only) | #681 |
| CCP-10 | Marketing messages | gate only (CCP-09); no templates, no campaigns | PARTIALLY IMPLEMENTED | #681 |
| CCP-11 | Automation | workflow definitions, loop detection, synthetic preview. No runner | MERGED (logic only) | #679 |
| CCP-12 | Cashier scanner | none | NOT STARTED | n/a |
| CCP-13 | Kiosk | none | NOT STARTED | n/a |
| CCP-14 | Integrations centre | none | NOT STARTED | n/a |
| CCP-15 | Analytics | none | NOT STARTED | n/a |
| CCP-16 | Entitlements | pure plan gate, B2B participation ungated, no pricing | MERGED (logic only) | #682 |
| CCP-17 | Sandbox | service-boundary guard only; database-boundary isolation NOT built | PARTIALLY IMPLEMENTED (merged) | #684 |
| CCP-18 | KWD precision and formatting | exact display on top of existing exact-decimal helpers | MERGED (logic only) | #683 |
| CCP-19 | Security acceptance | none | NOT STARTED | n/a |
| CCP-20 | Integration | none | NOT STARTED | n/a |

"MERGED (logic only)" means the pure module and its unit tests are on `main`; it has no route, table, migration or screen, and is not reachable by any user.

## Hosted CI evidence

Each PR passed the required `Typecheck & Test` check on its final head before the Owner merged it: #678 6008048, #679 cf59860, #680 b4624cd, #681 c186157, #682 d5cbd46, #683 d07952d, #684 658a0c3.

## Release and migration prerequisites (unchanged)

- Migration journal on `main` ends at 0122. Production and staging ledgers are at 0109; 0110 to 0122 are applied nowhere.
- No CCP migration exists. Every remaining capability that needs a table needs a migration numbered after 0122, the runtime-role manifest and customer-data inventory entries, and a governance update, and requires the Owner's instruction before any execution.
- Feature flags for new randomized-reward, badge and sponsored-drop functionality stay disabled by default.

## Owner decisions still open

1. Whether the migration-backed CCP groups proceed as authored-but-unexecuted migrations (the directive authorizes development; execution stays reserved).
2. Staging-first release of migrations 0110 to 0122.
3. Cashier Worker deploy-or-skip, overlay policy, spelling, re-onboarding, backups, password rotation (carried from earlier rulings).
