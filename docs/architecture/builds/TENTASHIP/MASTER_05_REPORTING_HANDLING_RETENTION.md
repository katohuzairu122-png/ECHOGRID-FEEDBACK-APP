# MASTER-05 — Reporting handling, retention safeguards (increment 1)

Status words (strict): implemented, tested. Not CI verified, merged, deployed or activated.

## Reuse
The unified report foundation is QUALITY-01 (`quality_reports`, append-only events, PCC workspace, reporter history, 730-day retention script, control `QUALITY_REPORTS_ENABLED`). This increment adds the missing handling layer only. No parallel reporting system was created.

## Delivered
- Migration `0189_quality_report_handling` (additive): one optional row per report holding priority (LOW/NORMAL/HIGH/URGENT), assignee, escalation time, retention class (STANDARD/EXTENDED/EVIDENCE) and legal hold. The frozen report row is untouched.
- `POST /api/v1/platform/quality-reports/:id/handling` (support and admin; role re-read from the database; generic 404 while the control is off). Atomic under the report row lock; assignee must be an active support/admin user; escalation and EVIDENCE classification are one-way; escalation, legal hold and evidence need a reason; every change writes an audit row naming changed fields and the internal reason, never the report text or the reporter.
- Queue now carries priority, assignee, escalated and legal-hold, ordered escalated first, then priority, then age. Detail carries current handling and its audited history.
- Retention purge (`scripts/quality-retention-purge.mjs`) skips legal-hold reports, EVIDENCE class and unexpired EXTENDED (provisional +1095 days). Retention days are provisional and configurable (`QUALITY_RETENTION_DAYS_PROVISIONAL`); no job is scheduled. The purge is exercised against synthetic records only (integration test) as the directive requires before any real retention job.
- PCC detail form (`handling-form.tsx`) and queue badges; 18 new `platform.console.quality.*` strings in en/ar/es/fr and 12 machine-drafted locales (AI_TRANSLATED, no human review claimed). Registry draft hashes recomputed.
- Runtime-role manifest: `quality_report_handling` INSERT/SELECT plus column-level UPDATE; no DELETE.

## Verification (local, disposable database)
API integration quality-handling 4/4, quality-lifecycle 11/11, quality-retention 5/5, runtime-role and E-2 sweep 17/17; web i18n, localization-drafts and quality component suites pass.

## Not delivered (exact dependencies)
- Screenshot attachments (R2 private storage, file validation, size limits, authorized access, malware protection, metadata minimisation, retention class, audit). Needs a deployed malware scanner endpoint (the existing media pipeline requires a ClamAV-class provider that is not configured here), a decision on bucket (reuse `ASSET_BUCKET` vs a new report-evidence bucket, which creates a resource) and an upload class in the media registry. OWNER-DEC-QI-03 deferred screenshots; MASTER-05 lifts the deferral but the scanner dependency is external. Nothing was built or created for it; reports remain text-only.
- Unified intake for complaints, community violations, account problems and operational incidents: the 10 existing categories cover product defects, translations, interface and security-vulnerability routing; customer/business complaints and community reports already have their own governed workflows (appeals, community reports). A single intake across them is a design change requiring an Owner decision on whether to merge those domains' tables.
- Retention cadence and job scheduling: unchanged, Owner decision; legal-hold and EVIDENCE exemptions are now modelled.

## Increment 2: screenshots and unified intake (implemented, tested; API complete, no upload UI yet)
- **Unified intake**: four categories added to the one report foundation (`CUSTOMER_COMPLAINT`, `BUSINESS_COMPLAINT`, `ACCOUNT_PROBLEM`, `OPERATIONAL_INCIDENT`; migration 0191 extends the check constraint). Technical defects, translation, interface and accessibility reports, suggestions and the confidential security path already existed. Community violations deliberately keep their own governed content-report and appeal workflow (no duplicate table). Labels in all 16 locales (machine drafts stay AI_TRANSLATED).
- **Screenshots** (migration 0190, control `QUALITY_ATTACHMENTS_ENABLED`, default off, also needs `QUALITY_REPORTS_ENABLED`):
  - private storage: the existing private `EVIDENCE_BUCKET`, key `quality-reports/<report>/<attachment>` (random ids, no client file name); no public URL.
  - validation: PNG or JPEG only, magic bytes must match the declared type, 2 MB ceiling checked before and after reading, at most 3 per open report (under the report row lock), only the reporter's own open report.
  - metadata minimisation: the existing `stripImageMetadata` removes EXIF/GPS, text and timestamp chunks before hashing; the reporter's identity is not stored on the attachment.
  - malware protection: external scanner contract (`ATTACHMENT_SCANNER_URL` + token, POST bytes, JSON verdict). Anything other than CLEAN or INFECTED (no scanner, timeout, error) is `SCAN_UNAVAILABLE`; only `CLEAN` is ever served. No scanner exists in this environment, so every upload stays unserved until one is provisioned.
  - authorized access: support/admin only, role re-read per request, served as a no-store download with `nosniff`, a sandbox CSP and a checksum re-check; every scan, view and sweep is audited (ids only).
  - retention: attachment content is immutable (trigger); deleting a report or an erased account leaves a tombstone (trigger) and the admin-only sweep removes the stored object, so purges never orphan objects. The purge script itself still has no storage credentials by design.
- Verified (local, disposable database, in-memory bucket, stubbed scanner): quality-attachments integration 7/7; runtime-role and E-2 sweeps pass.
- Still open: reporter upload control and PCC thumbnails/links in the web UI (needs new strings in 16 locales and a same-origin download proxy); a deployed scanner service; scheduling of the sweep and the retention purge (Owner cadence decision).
