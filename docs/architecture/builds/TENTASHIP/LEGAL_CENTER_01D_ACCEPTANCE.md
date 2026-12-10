# LEGAL-CENTER-01D — global acceptance at customer registration

Status: implemented, tested, browser acceptance run locally (below), CI verified (28/28), merged (#842, Owner). Not deployed; migration 0156 not applied to any shared database. Nothing here publishes legal text, activates a gate or touches existing acceptance records.

## Scope and reconciliation
- Reuses the existing consent ledger `consent_grants`. No second ledger. Migration 0156 only widens the purpose CHECK with `terms_acceptance`, `privacy_notice_presented`, `platform_marketing` (no table, no data change). NOT applied to any shared database.
- Applies to customer email registration only. Staff/business sign-up has no customer record to hold a ledger row; its acceptance belongs to LC-01G (kept separate by the roadmap). Its existing client-side checkbox is untouched.
- Each record points at the exact `legal_document_versions` row (`resource_type=legal_document_version`, `resource_id`), with version number, scope `slug:locale:jurisdiction` and the content digest in metadata.

## Behaviour
| Condition | Result |
|---|---|
| `LEGAL_ACCEPTANCE_ENABLED` not exactly `true` | Registration unchanged; nothing required or recorded |
| Gate on, Terms or Privacy not both published (GLOBAL, requested locale else English) | Same as above (inert) |
| Gate on, both published | Form shows a required unchecked Terms checkbox, the Privacy text linked to the exact version (no checkbox), and a separate unchecked optional marketing checkbox |
| Server | Request must name the CURRENT published Terms and Privacy ids, else 422 `LEGAL_ACCEPTANCE_REQUIRED` / 409 `LEGAL_VERSION_STALE`; refusal precedes the non-enumerating 202 and does not depend on the email |
| Completion | The sealed signup carries the ids; records are written in the same transaction as the account, idempotently. The version the customer saw is recorded even if superseded before they confirmed |
| Existing customers / new version | `GET/POST /consents/legal-acceptance`; web redirects dashboard to `/loyalty/accept-terms` when required (fails open on a status error) |
| Withdrawal | Terms/Privacy records answer 409 `CONSENT_NOT_WITHDRAWABLE` (evidence, not a consent); platform marketing withdraws like any consent |

## Open items (not engineering)
- Which changes are "material": any newly published version triggers re-acceptance until lawyers classify materiality (an additive flag could follow).
- Wording of the UI labels is product copy awaiting legal review; the 12 offline locale drafts are unapproved.
- Applying 0156, setting `LEGAL_ACCEPTANCE_ENABLED` (API and web) and publishing the texts are Owner decisions.

## Verification (actual)
API unit suite, real-Postgres integration (7 tests, run twice), web unit suite, both `tsc` clean, i18n gate complete. Browser acceptance (local, Chromium via Playwright, real API on `wrangler dev --local`, `next dev`, disposable Postgres, SYNTHETIC documents; nothing shared was touched):

| Phase | Setup | Result |
|---|---|---|
| A | gate off, nothing published | 4/4 pass: legacy form, no acceptance controls, account created, no consent records |
| B | gate on, nothing published | 4/4 pass: inert, legacy form, registration records nothing, existing customer not redirected |
| C | gate on, Terms and Privacy published (en/fr/ar) | 11/11 pass: required unchecked Terms box, unchecked optional marketing box, Privacy linked to its exact version, native block without the tick, version-bound records, marketing recorded only when chosen, stale version refused with no account then recorded on the new version |
| D | Terms v2 published after a customer accepted v1 | 6/6 pass: redirect to `/loyalty/accept-terms`, blocked without the tick, v2 recorded, v1 record untouched, no further redirect |
| Visual | mobile 390px Night, Arabic RTL | 2/2 pass: no horizontal overflow, RTL with Arabic labels |

Notes: the confirmation link was read from a temporary console-mailer log line (reverted, never committed); no real email was sent. The local per-IP registration limit (429) required distinct client IPs between runs. These are local results only; hosted CI and Owner acceptance remain open.
