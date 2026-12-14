# INFINICUS LLC — TENTASHIP MEDIA-04B/D-FINAL Owner Resolution

- Resolution reference: `TENTASHIP-MEDIA-OD-02`
- Decisions covered: MEDIA-D23 through MEDIA-D28
- Submitted: 2026-12-14 (conversation date; not an executed signature date)
- Status: **Owner-submitted conditional development directive; formal execution fields uncompleted.**
- Scope: further technical development, configuration preparation and isolated testing only.

This record preserves the Owner's submitted resolution. The final decision selection, Owner name, date and signature/authorization reference were not filled in. Do not infer a signature, unconditional approval, expenditure authorization, activation, or authorization to merge from this record. The conditional development direction below is the basis for technical planning and disposable testing under the existing standing development authorization.

## Submitted resolution

### MEDIA-D23 — Private Storage

Approve Cloudflare R2 as the authoritative private media storage provider. Require isolated staging and production environments, authenticated delivery, opaque object identifiers and prohibition of public bucket access.

### MEDIA-D24 — Processing Infrastructure

Approve a private, isolated and containerized processing service using FFmpeg, Pillow and ClamAV, subject to runtime security and workload acceptance testing.

### MEDIA-D25 — Visual Moderation Provider

Approve AWS Rekognition as the preferred visual moderation provider, with Frankfurt (`eu-central-1`) as the proposed processing region and private S3 storage for temporary video analysis.

Actual provider authorization, credentials, expenditure and personal-data transfers remain subject to separate approval.

### MEDIA-D26 — Moderation Policy

Approve `TENTASHIP-VISUAL-POLICY-1.0` as the proposed policy identifier.

Adopt a provisional minimum detection confidence of 50% for acceptance testing. Require authorized human review of visual moderation findings and fail-closed handling of unavailable, incomplete or inconsistent screening evidence.

### MEDIA-D27 — Commercial Governance

Approve the following proposed official-media pilot limits for implementation and testing:

- Reserved storage: 10 GiB.
- Monthly image submissions: 500.
- Monthly video submissions: 100.
- Monthly media delivery: 100 GiB.
- Maximum concurrent processing jobs: 2.
- Maximum processing attempts: 3.
- Proposed monthly operating budget: USD 25.

These limits do not authorize expenditure or establish customer-facing commercial entitlements.

### MEDIA-D28 — Retention Governance

Approve `TENTASHIP-MEDIA-RETENTION-1.0` as the proposed retention framework, including classification-based retention, deletion eligibility verification, protected audit evidence, legal holds and independent deletion authorization.

Automatic physical deletion must remain disabled until the detailed schedule has passed legal, security and operational acceptance.

## Protected technical limits

- One attachment per content revision.
- Maximum image size: 3 MiB.
- Maximum video size: 5 MiB.
- Maximum video duration: 10 seconds.

## Restricted authorization (as submitted)

Approval of this resolution authorizes further technical development, configuration preparation and isolated testing only.

It does not authorize:

- Paid infrastructure provisioning.
- Production or staging deployment.
- Shared database migration.
- Production provider credential activation.
- Transfer of real user media to external processors.
- Media publication activation.
- Production media deletion.
- Commercial entitlement activation.
- Pull request merging.

All such operations require separate, explicit Owner authorization.

Owner decision: APPROVED / APPROVED WITH AMENDMENTS / DEFERRED — selection unmarked.

Owner: ____________________

Date: ____________________

Signature or authorization reference: ____________________

## Implementation interpretation (non-binding technical register)

The 10 GiB storage and 100 GiB delivery ceilings equal 10,737,418,240 and 107,374,182,400 bytes respectively. The count allowances refer to official-media pilot testing, not business or customer subscriptions. The 50% detection confidence is an acceptance-test setting only; it is not a safety guarantee or automatic rejection threshold. The USD 25 amount is a proposed budget ceiling, not a payment instruction, provider quote or enforced spend cap. Individual budget allocations, staging quotas, deployment host/CPU/RAM, production threshold activation and numerical retention durations were not included in the submitted resolution; they remain unapproved. The proposed region is not authorization to transfer media.

Keep feature, provider and cleanup activation closed. Do not set live values or modify deployed infrastructure. Configuration preparation must use placeholders and synthetic test fixtures only; do not create secrets. Existing R2 buckets have been observed to have public managed domains disabled and no custom domains (earlier read-only inspection); the dedicated binding and environment isolation remain to be accepted, not assumed.

## Verified prior development baseline

- PR #893: externally merged, 29/29 hosted workflows passed on `6fa3625945e0142a60a2a6448aec97b19c21f2d9`.
- PR #897: externally merged, 28/28 hosted workflows passed on `e7cce093d381a9f65a53218f59e8fff7f5631fe3`. CI/CD run 49203657371 and isolated provider run 49203657503 succeeded.
- Migration journal through 0172: official quarantine, attachments, durable processing jobs. The journal and successful disposable tests do not establish shared database application.
- Hosted component browser tests and isolated provider tests do not establish actual credentialed AWS/R2 processing, signed-in media-enabled full-stack acceptance, production deployment or activation.

## Outstanding technical acceptance (ordered, no restart of merged work)

| Block | Scope | Required proof |
| --- | --- | --- |
| MEDIA-04BD-F01 | Durable provider completion identity, output checksum and policy binding, idempotent authenticated polling/recovery (or separately secured callbacks if required) | Replay, pending, timeout, cancellation, worker restart and duplicate-result tests; no acceptance from unverified provider response |
| MEDIA-04BD-F02 | Official-media human review, notices, reviewer separation and appeals via existing governance foundations | Automated findings cannot publish; decisions preserve evidence and cannot bypass technical/malware/authority gates |
| MEDIA-04BD-F03 | Retention classification, legal hold, deletion eligibility and dry-run cleanup | No physical deletion; held/live/appealed evidence excluded; explicit later schedule and execution approvals |
| MEDIA-04BD-F04 | Atomic storage, submission, delivery, attempts and concurrency accounting | Synthetic/disposable tests at the submitted boundaries, concurrency and idempotency proof; no customer entitlements or spend |
| MEDIA-04BD-F05 | Private runtime and storage configuration preparation, then authorized disposable integrated acceptance | Separate infrastructure, credential, data-transfer and expenditure authorization before external operations; synthetic media only until separately authorized |
| MEDIA-04BD-F06 | Final hosted tests and signed-in browser journeys | Exact final commit CI; genuine integrated browser evidence; no release readiness before all requirements |

This register does not replace existing authoritative publishing, moderation, authorization, migration or release controls. No runtime implementation, infrastructure action, migration or policy activation is performed by registering this document.
