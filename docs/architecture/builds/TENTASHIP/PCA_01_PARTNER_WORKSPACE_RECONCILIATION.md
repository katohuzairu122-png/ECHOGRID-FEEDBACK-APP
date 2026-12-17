# PCA-01 — Partner workspace and architecture reconciliation

Status: implementation candidate; not operationally accepted or deployed. Owner requested PCA-01 after the PCA v2 proposal in draft PR #957. This slice can be reviewed independently without treating the full v2 policy as approved.

## Existing authority and integration

| Domain | Existing authority | PCA-01 change / boundary |
|---|---|---|
| Partner terms | `GET /partner-credits/consent/terms`, `PARTNER_TERMS_V1` / PC-ECON/1 | Existing statement and SHA-256 digest unchanged. Display original English text, collapse technical digest. New page title uses Tentaship presentation only. |
| Partner enrollment | `partner_program_enrollments`, `PartnerEnrollmentService.findForBusiness` | Add GET /partner-credits/consent/status under authenticated live tenant, business-wide billing:manage; exclude branch context, cashier and impersonation. Return own business ID and recorded status/policy/accepted/effective/suspended timestamps, or explicit null. No private actor IDs. Not a live credit-eligibility determination. |
| Consent | Existing POST /partner-credits/consent/accept, policy checks and audited receipt | No acceptance form, no POST changes, no automatic enrollment. Acceptance does not imply enrollment. |
| Enrollment approval | Existing service distinguishes acceptance from platform administrator approval | No new application states, approval endpoints or activation. Persisted states only: active, suspended, left. Absent differs from denied/unavailable. |
| Orphan Settlement | Split 06; business workspace /dashboard/settlements | Permission-checked link for settlement:view. Existing server-side settlement authority and all customer consent checks remain. |
| Partner Credits | Split 07, distinct partner_credits:view permission; ledger/projection and frozen PC-ECON/1 policy | No account balances exposed or synthesized, no permission grants, no credit mint/vest/reverse or billing actions. A later separately authorized credit read contract is needed. |
| B2B network | Separate B2B participation, directory and collaboration authority | Not a proxy for Partner enrollment; no data mixing. |
| Membership and acquisition | Existing consented join and attribution; ordinary business loyalty independent | No acquisition capability, matching, offers, transfer of member records or automatic joins. Commercial activity card retains the existing inactive-service copy. |
| Business exit | BIZ-CLOSE-01 request-only; processing remains blocked on policy | No continuity cases, closure processing, obligation disposition or redistribution. |
| Notifications | Existing operational notification workstream | No new notification category or delivery authorization in PCA-01. |

## Workspace

Preserves /dashboard/billing/partner-terms and the billing entry point. Responsive header and three cards (recorded enrollment, orphan settlement, commercial activity), followed by canonical policy terms and expandable digest. Uses current workspace tokens, native details/summary, logical CSS and existing localized labels; no locale catalog or approved revision changes. Original legal statement remains English and is explicitly marked lang=en/dir=ltr. This is not a new translation or a legal amendment.

## Acceptance

- Real HTTP/disposable PostgreSQL tests: own-business recorded status, deliberate absence, business-wide billing management, foreign tenant/branch denial, original terms and digest.
- UI tests: recorded states, no accept/enroll controls, collapse digest, permission-gated settlement link, denied/unavailable terms. Response parser rejects missing, malformed and foreign payloads.
- Verify exact-head CI and browser presentation in Day/Night, mobile and RTL before release. No migration, data backfill, shared-database change or new financial activation required.
- Existing policy status and enrollment dates are recorded facts, not permission to award credits. No evidence of actual production enrollment has been claimed.

## Remaining owner gates

PCA-02 must not start closure processing without the approved authority, obligations, retention and refund/disposition policy. PCA-03 must reconcile the historical PC-ECON/1 terms with separately approved Tentaship capability terms and acceptance requirements. PCA-04 onward remain gated by the v2 decision register. No architectural or economic approval is inferred from merging this workspace PR.
