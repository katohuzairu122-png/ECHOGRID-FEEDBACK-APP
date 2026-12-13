# GOV-ENG-05/06 — Infrastructure and database diagnostics

First implementation slice; no provider credential, binding, account, database role, migration, deployment or activation is provisioned. Both diagnostic controls are false by default. All reads occur only after GOV-ENG-03 authorization in the standalone private Worker.

## Infrastructure

Fixed Cloudflare GET requests for two Owner-configured Worker script deployment lists and cron schedule lists, plus first-page queue metadata filtered to configured queue names. No caller-controlled path, arbitrary URL, redirect, write method, raw provider response or token exposure. Four-second request deadline and bounded 256 KiB response. Metrics distinguish observed, unavailable and not-configured. Deployment record counts, schedule counts and queue presence are not proof of uptime, current release version, queue backlog or cron execution success; those require separate verified telemetry.

Provision only an account-scoped least-privilege read token for the approved Workers/queues and confirm actual read permissions before activation. Use private configuration for TECC_CF_ACCOUNT_ID, TECC_CF_METADATA_TOKEN, TECC_CF_API_WORKER, TECC_CF_WEB_WORKER and TECC_CF_QUEUE_NAMES (comma-separated). TECC_INFRA_DIAGNOSTICS_ENABLED remains false. No broad account administration token.

Provider references: https://developers.cloudflare.com/api/workers/deployments/methods/list/ ; https://developers.cloudflare.com/api/workers/scripts/schedules/methods/get/ ; https://developers.cloudflare.com/api/queues/methods/list/ .

## Database

Use a separate TECC_DIAGNOSTICS_HYPERDRIVE binding to a dedicated no-write role; do not reuse application runtime, migration or database-owner credentials. No binding is supplied by repository configuration. Set only after approved provisioning and validation. TECC_EXPECTED_DATABASE, TECC_EXPECTED_BRANCH and TECC_EXPECTED_DIAGNOSTICS_ROLE must be explicit. The adapter requires the Neon branch setting to match, exact database and role identity, read-only transaction and absence of elevated/broad read/write role flags. Missing branch evidence refuses further reads. Validate the actual Neon branch setting against provider evidence before activation; do not spoof it or relax the check.

Read fixed catalog table count and bounded Drizzle migration timestamps only; compare against the bundled journal identities, count missing, unexpected and duplicate entries. Do not read application rows, return raw ledger timestamps/hashes, run arbitrary SQL or expose connection strings. ROLLBACK on every begun transaction; bounded connection/query/statement/lock timeouts. No automatic repair. Metadata does not verify schema completeness, grants beyond checked flags or backup/restore readiness.

Before provisioning: demonstrate exact branch mapping, role non-ownership/non-membership in privileged roles, no participant-table access, only required catalog and migration-ledger SELECT, no writes or arbitrary function authority. Rehearse on disposable database, verify Hyperdrive behaviour, scope and query caching settings. Recovery coverage and actual restore rehearsal are GOV-ENG-11 gates.

## Validation

Previous 03/04 head CI/CD failed at Typecheck API: Cloudflare TextDecoderConstructorOptions does not admit fatal. Replace with byte-preserving UTF-8 round-trip check; no weakening of malformed input rejection. New synthetic tests cover disabled, invalid config, fixed GET projection, failure vs zero, read-only transaction, database identity denial, migration differences and redaction. Exact-head hosted CI, provider contract validation, staging and independent Owner acceptance remain pending. No live data inspected.
