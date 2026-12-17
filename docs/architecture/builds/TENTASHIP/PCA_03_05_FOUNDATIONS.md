# PCA-03–05 — guarded implementation foundations

Status: implementation candidate, not complete or activated. PCA v2 architecture PR #957 is merged; PCA-01 #958 is separate. PCA-02 has no accepted authoritative exit occurrence/cohort or approved closure processing policy. These blocks therefore implement only independently safe foundations.

| Block | Delivered | Still gated |
|---|---|---|
| PCA-03 | GET /api/v1/partner-continuity/readiness; actual own-business legacy enrollment and current verification fact, independent settlement/acquisition/continuity projections | New capability records, approved Tentaship terms, exact version acceptance, independent enrollment approval and lifecycle |
| PCA-04 | Internal strict Zod draft contract; proposed complimentary item, first-purchase discount and destination-funded bonus points; dates, capacity, conditions, fulfillment description and branch selectors; review never authorizes publication | Approved categories and economics, actual business-owned branch resolution, draft persistence, moderation, reservation, issuance, expiry and fulfillment |
| PCA-05 | Internal pure candidate filtering and deterministic neutral ordering for authoritative-fact adapter testing; rejects unconfirmed/reversed exit, ineligible/opted-out customer, origin business, inactive/unverified partners, missing approvals, exhausted/expired offers and existing relationship | Actual exit/cohort and consent source; approved matching criteria, customer workspace and invitations, transactional selection/join, notifications |

No ranking weights are chosen. Category/area are optional customer-selected exact filters in the proposed preview; no GPS or sensitive attributes are collected. The preview must never be called with client-supplied asserted eligibility. No endpoint exposes the preview. Production adapters need fail-closed source revalidation and atomic reservation; an in-memory filter is not a reservation or a live eligibility decision. No offer copy is published; branch IDs and conditions are structurally validated only, not proven truthful or policy-compliant. No credit amount, financial benefit or billing discount is approved.

Readiness endpoint uses live authentication, tenant context, business-wide billing:manage and denies branch selection, cashier and impersonation. No actor IDs, verification evidence, customer identities, balances or cross-business reads. Read-only current facts do not grant capability. Existing Split 06/07/08 and PC-ECON/1 terms remain untouched.

Tests cover readiness and missing/expired verification, candidate draft structural rejection, match filtering and opt-out, actual HTTP role and tenant boundary, and absence of mutation/matching routes. Hosted CI execution required. No migration or production activation. UI integration, 16-locale copy, browser acceptance and provider changes not included.

Owner gates remain as in PARTNER_CONTINUITY_ACQUISITION_V2.md. Do not report PCA-03, 04 or 05 as operationally complete until those gates and acceptance are satisfied.
