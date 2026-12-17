# PCA-03-FINAL — Partner capability enrollment and participation lifecycle

Status: guarded implementation candidate. No terms publication, runtime activation, financial activation or production migration authorized by this PR.

## Architecture

Migration candidate 0185 follows pending migration 0184 in PR #968; this branch is stacked on that PR and must not merge before it. Reconcile the journal and regenerate the schema snapshot if other migrations land first. The snapshot was derived programmatically from the prior snapshot; hosted Drizzle drift validation and PostgreSQL replay are required.

- partner_capability_terms: independent immutable versioned text and SHA-256 digest, operator authorization digest, effective time, one-way retirement. One unretired version at a time. No terms seeded. Only a separately authorized operator can publish a reviewed version; the application runtime has SELECT only. This is separate from historical PC-ECON/1 and candidate PC-ECON/2 economics. A digest alone is not evidence of policy approval.
- partner_capability_applications: exact business/capability/version/digest acceptance, applicant and acceptance time, state and latest transition actor/time. One live application per business and capability. Original consent immutable. Transitions commit with semantic audit evidence in the same transaction.
- Independent settlement and acquisition capabilities. Continuity participation is derived only when both are effectively active. This does not confer legacy orphan-settlement authority, credit eligibility or offer/matching permission.
- Existing business-wide billing:manage authority is reused as the consent boundary. Current business verification is required when applying and approving. Platform reviewer must be an active administrator other than the acceptor, with no current role grant at the business. Branch contexts, managed cashier accounts and impersonated sessions are denied.
- Effective participation is rechecked against current verification and current exact terms, not inferred from the stored active flag. Retirement or expiry makes the status ineffective. Suspended participation is not automatically restored; withdrawal and fresh consent/application/approval are required. An existing stale application must be withdrawn before replacement.
- Status includes current applications and bounded recent history; no actor IDs or operator authorization digest exposed to the business.

## Lifecycle

pending -> active | rejected | withdrawn
active -> suspended | withdrawn
suspended -> withdrawn

Rejected and withdrawn records are terminal. No direct reactivation, no auto-enrollment or automatic transfer. Exact pending application replay is idempotent. Transition retries by the same actor to the same target state return the existing result. Audit records preserve state transitions; no ledger or historical PC-ECON/1 changes.

## HTTP boundary

All new routes require PCA_CAPABILITY_ENROLLMENT_ENABLED=true, absent by default. No configured or seeded value introduced. Business-facing routes use established authentication, tenant resolution and business-wide billing management:
- GET /api/v1/partner-continuity/capabilities/terms
- GET /api/v1/partner-continuity/capabilities/status
- POST /api/v1/partner-continuity/capabilities/applications (explicit accepted=true and exact current version/digest)
- POST /api/v1/partner-continuity/capabilities/applications/:id/withdraw

Platform admin routes:
- GET /api/v1/platform/partner-capabilities/applications (bounded pending queue)
- POST /api/v1/platform/partner-capabilities/business/:businessId/applications/:id/decision (explicit action/reason code)

New routes use no-store responses; the prior readiness and legacy settlement routes remain unchanged. The flag is a prelaunch hold on all new routes; a live programme needs a separately reviewed incident-mode policy that preserves access to withdrawal and history.

## Security and validation

Migration guard prevents consent rewriting and invalid state transitions; separate term retirement, independent review, same-business verification and business-wide consent checks. Runtime-role manifest and both generated SQL files updated from the existing generator (SELECT-only terms, INSERT/SELECT and three update columns on application records). No database grants actually applied.

Disposable PostgreSQL integration test exercises flag-off behavior, tenant isolation, exact terms, unverified business exclusion, independent approval, separate capability status, suspension/withdrawal and fresh application, and historical text immutability. Hosted CI and actual migration rehearsal required. No test success is asserted before execution.

The predecessor R21 failure was caused by three newly unclassified exit references. Both #968 and this stacked branch now contain an evidence-insert trigger checking same-business linked receipt authority, and the R21 specification classifies the three guarded references. Rerun actual hosted checks; do not infer success from a code change.

## Remaining authorization and integration gates

1. Complete and merge #968 only after its checks pass. Reconcile migration 0185 after the parent merge.
2. Owner/legal approval of exact Tentaship participation terms, allowed capability conditions, applicability, renewal and retention rules. Approved text is not invented or seeded by this development. Operator publication procedure and authorization custody remain outstanding.
3. Business workspace consent/application/withdrawal interfaces, platform console approval and lifecycle controls, localized copy and browser acceptance remain outstanding. Current implementation exposes guarded APIs, not new browser controls. Existing readiness presentation still reflects the disabled programme.
4. Offer publication/reservation/fulfillment (PCA-04), consented customer continuity and matching (PCA-05), attribution and economics remain separate. Acquisition benefit rules and PC-ECON/2 financial parameters remain unapproved.
5. Actual migration, runtime grant provisioning, restricted-role security tests, operational acceptance and separate production release approval. No production activation performed.
