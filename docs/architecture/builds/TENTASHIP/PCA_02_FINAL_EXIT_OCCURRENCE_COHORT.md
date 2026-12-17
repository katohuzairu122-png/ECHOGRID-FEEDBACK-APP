# PCA-02-FINAL — Exit authorization, cohort capture and continuity activation candidate

**Status:** implemented transactional candidate, not authorized for runtime or production. PR #965 (assessment and nonbinding independent review) is a prerequisite. #957, #958, #961 and #962 were merged at the inspected baseline. Owner requested development of PCA-02-FINAL; no separate governing legal/retention/economic authorization or actual exit evidence was supplied.

## Durable architecture

Migration candidate 0184 adds four tables, without seeding any policy, evidence, business exit or customer record:
- business_exit_policies: operator-controlled versioned authorization digest and effective/revocation timestamps.
- business_exit_evidence: same-business evidence and disposition/retention digests, prepared/reviewed assessment receipt references and distinct administrator references. Evidence is immutable; review alone does not constitute proof.
- business_exit_occurrences: unique evidence use and at most one unreversed occurrence per business. One-way reversal preserves the original event.
- business_exit_cohort: original membership reference only, unique per occurrence; foreign-business additions and additions outside the capture transaction are rejected. No contact information, customer names, purchase payload, points, or independent customer IDs copied.

All four tables are NO_ACCESS in the existing runtime-role manifest. No runtime route, policy seed, production execution command, or evidence-writing endpoint is added. The candidate migration/snapshot are authored against 0183, not verified by a locally executed generator. Require hosted db:check, fresh PostgreSQL migration and restricted runtime verification before merging. Rebase/renumber if another migration lands first.

## Transactional candidate

ExitActivationCandidateService is an internal, operator-only development candidate. Given a business ID, a pre-existing approved evidence record, and the independent reviewer identity, it rechecks:
1. Already archived, nondeleted business. Archive alone never proves exit. This service does not archive or legally close a business.
2. An effective, unrevoked operator policy and evidence bound to that business.
3. Distinct active platform administrators, neither with a current origin business grant; final actor matches the reviewer.
4. Same-business PCA-02 prepared and acknowledged review receipts, exact assessment digest agreement, actor and chronology consistency, archived status and business revision in assessment, and unchanged existing obligation inventory.
5. No active conflicting occurrence and no reuse of revoked evidence.

Within one serializable PostgreSQL transaction, lock the business row, insert the unique occurrence, capture original eligible membership references, and commit an audit receipt with aggregate count. Include customers with zero points. Current active/suspended membership of a live, active non-erased global customer qualifies for the **cohort snapshot**, regardless of balance. Ordinary departed and foreign members are excluded. The effective time is the database transaction's confirmation snapshot, truncated to milliseconds; it is NOT a backdated estimate of when the physical business closed or first archived. Historical pre-confirmation memberships that have already changed cannot be reliably reconstructed. This cutoff is a proposed design choice requiring Owner review.

The current cohort-link lookup rechecks present business, policy, reversal, customer and membership state; it is not consent, an acquisition entitlement, a customer-facing roster or notification authorization. A one-way operator reversal stops this lookup without modifying loyalty balances, independent memberships, obligations or completed transactions. The existing BIZ-CLOSE-01 processing blocker is unchanged.

## Activation gates and remaining defects

- Operator evidence-custody workflow is **not implemented**. Digests bind approved documents only after an authorized process verifies the documents, scope, two independent decisions and obligations. A hash alone is not verification, and no client can submit an authorization record through the application.
- Approve EXIT-D01–D10 and the effective-time/cohort cutoff, plus jurisdiction-specific retention/erasure/legal-hold and disposition rules. A membership FK cascade handles hard deletion; controlled soft-erasure can still retain the reference unless the separate privacy integration removes it. No live cohort collection until this is resolved.
- Real terminal exit policy and final authorization/approval UI are not implemented. Existing archive state and nonbinding review remain prerequisites, not terminal permission. No automatic customer redistribution or new notices.
- Full operator authentication, evidence custody, final approval and reversal authorization procedure, restrictive role/grants review, end-to-end concurrency, retry handling, negative security tests, actual #965 receipt integration, migration rehearsal and browser acceptance remain required. Operator service is not callable through the application.
- No approved policy is introduced by this PR. No business closure, customer-level case, loyalty transfer, reward conversion, credit issuance, customer-facing acquisition or production migration is performed.

## Candidate acceptance tests

Added disposable-loopback PostgreSQL integration tests with synthetic policy/evidence/review records, asserting missing/foreign evidence denial, distinct reviewer authority, actual occurrence/cohort persistence, zero-balance inclusion, exclusion of departed/foreign members, idempotent replay, immutable evidence, no business/loyalty mutation and one-way reversal. These are synthetic operator transaction tests, not end-to-end verified business exits. Test execution and exact-head CI are pending.
