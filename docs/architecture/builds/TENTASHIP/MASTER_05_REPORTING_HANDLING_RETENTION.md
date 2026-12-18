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
