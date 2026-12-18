# MASTER-02: Platform customer administration completion (TENTASHIP-OD-MASTER-02)

Purpose: finish the customer workspace of the Platform Control Console (PCC-05 / OPS-COR-01D) on top of the existing customer directory, without changing its privacy model ("present, not exposed"). Status words follow `FOLLOW_UP_SCHEDULE.md`.

## Scope delivered

| Block | What | Where |
|---|---|---|
| 02a | Account-report queue, detail and review UI over the existing admin-only routes | `apps/web/src/app/platform/customers/reports/*`, `lib/account-reports.ts`, `reviewAccountReportAction` |
| 02b | Account intelligence card (verification, membership counts by status, Community status and pilot eligibility, referral counts, creation date, last visit for administrators only) | `apps/api/src/platform/customer-intelligence.ts`, `platformCustomerIntelligenceSchema` |
| 02c | Customer sanction appeals (submit, list own, administrator queue/detail/decision) and audited administrative language correction | `customer-appeals.service.ts`, `customer-appeal.routes.ts`, migration `0186_customer_sanction_appeals`, `platform/customers/appeals/*`, `loyalty/dashboard/appeals`, `PUT /platform/customers/:id/language` |
| 02d | OPS-COR-01E reconciliation | register, section below |

## Privacy and authority

- Intelligence returns counts, statuses and dates only: no names, contact details, messages, credentials, business identifiers, points or balances. A test asserts that none of these appear in the response.
- `lastVisitAt` is returned to administrators only. Support receives the other facts. Billing is refused (403).
- Report review and appeal decisions are administrator only. A review is evidence: it changes no membership, balance, consent or customer. Business identifiers are shown as the first 8 characters.
- Appeals: a customer can appeal only a sanction on their own account, once. The administrator who applied a sanction cannot decide or be offered its appeal. An overturn lifts a restriction through a normal `lift` entry in the hash-chained `customer_sanctions` history, and only when the appealed sanction is the restriction in force. A warning has nothing to lift.
- Language correction: administrator only, reason required, audited (`customer.language_corrected_by_platform`, old and new value). The customer can still change their own language.

## Controls

| Control | Default | Effect |
|---|---|---|
| `LOYALTY_ACCOUNT_REPORTS_ENABLED` | off in staging and production | Report queue/detail/review answer 404; the console page says reports are not enabled. |
| `CUSTOMER_APPEALS_ENABLED` (new) | off (absent from config) | Customer and administrator appeal routes answer 404. |

Neither is activated by this change. Activation is an Owner instruction.

## Migration 0186 (additive)

Creates `customer_sanction_appeals` only (checks for status, statement length, review shape, lift link; unique per sanction; indexes). No existing table or row is touched; running code that predates it ignores the table.

- Applied to a disposable database (`it_x969`, migrated through 0185) and exercised by `master-02c-appeals-language.integration.test.ts`.
- Rollback (verified inside a transaction): `DROP TABLE customer_sanction_appeals;` Safe while the table is empty. If appeals exist, export them first; dropping destroys appeal evidence. The `customer-data-inventory` integration test classifies the table (`governance_hold`).
- Shared databases: not applied. Staging and production execution stays governed by the migrate workflows and the Owner's environment approval; take the Neon snapshot first for production.

## Decision for the Owner (not decided here)

A suspended or banned customer cannot sign in to any customer route by design (`customer-authenticate` answers 401 for a non-active customer, and sessions are revoked). The appeal routes therefore serve customers who are active (warned or limited). Appeals by suspended or banned customers need either an appeal-only credential path or an intake through support and complaints. This change does not weaken session security to provide one.

## OPS-COR-01E reconciliation (02d)

- PR #902 (block A) and PR #978 (customer mutating-route sweep) are merged. The register row that still read "draft PR #902; CI pending; not merged" is corrected.
- Re-run on current code against a disposable PostgreSQL through the Worker (`customer-403-sweep` 3/3, `customer-403-mutating-sweep` 3/3): a customer with a verified phone is never refused with 403 on any customer route; without a verified phone only the documented `PHONE_VERIFICATION_REQUIRED` gate (Community feed and follows) refuses; a pending deletion is refused only with `ACCOUNT_DELETION_PENDING`. No authorization defect was found, so nothing was weakened.
- A suspended or banned customer receives 401 by design (above); that is not a 403 defect.
- Live-account evidence on staging or production is NOT collected: it needs Owner-designated test accounts and a deployed build. Recorded as not done.
