# PCA-02 — Business Exit Governance: current assessment and independent review

**Status:** Implementation candidate. The earlier branch was empty and four commits behind main; this completion candidate starts from current main, including merged #957, #958 and #961. No activation.

## Delivered

- GET /api/v1/platform/business-closure/business/:businessId/assessment: platform administrator only, live current business status and most recent closure request, existing closure obligation counters, current non-erased membership and unconfirmed issued reward inventory, snapshot digest. Read-only repeatable-read transaction. Counts are current, not a historical affected cohort or adjudicated orphan claims.
- POST .../assessment/prepare: independent administrator, archived business or pending request only, exact current snapshot digest; transactionally records a nonbinding audit receipt. Identical same-actor retry returns the prior receipt.
- POST .../assessment/:receiptId/review: a different independent administrator reviews the same digest, with acknowledgement or investigation outcome, never approves exit. Foreign receipts, stale facts, self-review and conflicting review rejected. Receipt writes serialized per business. Existing audit middleware suppresses duplicate generic audit rows.
- Platform business detail displays current closure obligations and the existing blocked-policy message for administrators. No approval/processing button. Review actions currently API-only.
- No additional schema or permissions; existing platform administrator guard and audit trail reused. Audit metadata contains operational counts and business/request identifiers, not customer IDs, contact information, or evidence document contents.

A request or archived status is not proof of permanent closure or voluntary exit. A review receipt is not an authoritative exit occurrence, and the snapshot digest is not proof of real-world exit. Current membership counts may change; historical eligibility cannot be inferred from them. The existing closure obligation counters have their original definitions. Review detects changed snapshot facts, not every underlying membership substitution that preserves aggregate counts. No customer-level cohort hash is persisted. No customer-level audience data is exposed.

## Required policy resolution before operational PCA-02

1. Authoritative business exit evidence (permanent cessation vs voluntary platform exit), source, effective timestamp, verification and independent final decision authority.
2. Customer obligation disposition: issued rewards, unspent points, outstanding refunds/contractual obligations, subscriptions, sponsorships and open disputes. No automatic forfeiture or transfer.
3. Applicable legal retention, hold and erasure rules. Distinguish customer continuity from legal business closure. No universal retention duration is invented.
4. Historical cohort snapshot/cutoff, reversal and current customer eligibility/consent revalidation. No automatic enrollment or marketing. Separate opt-out and notice policy.
5. Separate approved migration design for authoritative exit occurrence/cohort, including uniqueness, privacy lifecycle, audit and least privilege; actual database and browser acceptance.

Proposed operational policy for Owner review: only verified terminal platform exit qualifies; two independent platform administrators, neither a business member, confirm evidence and documented dispositions; preserve existing ledgers and separate eligible orphan settlement; no loss of rights for declining an alternative; no raw points conversion or creditor release by platform assertion. Legal and contractual obligations cannot be waived by this programme. The authority and disposition policy must be approved before any terminal transition. Temporary suspension, invoice cancellation, pending/cancelled requests and archive flags alone do not qualify.

## Validation

Added real HTTP integration tests (loopback disposable PostgreSQL): zero-balance members included, departed members excluded, missing/foreign/unauthorized reads, snapshot staleness, concurrent preparation, self-review denial, independent receipt, replay/conflict and no operational mutation. Test execution and browser acceptance pending. Existing role seed and runtime role must pass hosted checks. No shared database writes, closure processing, migrations, notifications, financial operations or deployment.
