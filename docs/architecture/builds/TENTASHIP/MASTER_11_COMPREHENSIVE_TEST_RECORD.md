# MASTER-11 — Comprehensive testing record

Local run on 2026-12-18, synthetic data only, PostgreSQL 16.15, branch `claude/master-03-final-1797600200`. No test was disabled or weakened; two assertions were corrected to the new 14-category contract (documented in MASTER-09).

| Layer | Result |
|---|---|
| API unit/contract/authorization (435 files) | **6034/6034 pass** |
| Web unit/component/i18n/a11y-semantics (383 files) | **3197/3197 pass** |
| Real-Chromium component suite (desktop + phone, 16 languages incl. RTL, axe WCAG 2.2 AA Day/Night, keyboard) | **1162 passed, 0 failed, 44 skipped** |
| Clean migration replay: all 194 migrations on a fresh PostgreSQL 16 database | **success (297 public tables)** |
| API integration suite (280 files), first pass on a replayed database **without** permission seeds | 230 failed (all missing role/permission seed rows: harness error, not product) |
| Same suite after the documented seeds, shared database, parallel files | 2534 passed, 23 failed (cross-file contention on one database and database-name guards) |
| The 27 failing files re-run serially on a database named `echogrid_test` | 306 passed, 5 failed |

## The 5 remaining local failures (not resolved here; not hidden)
- 4 × `stripe-evidence-*`: the native `secure_file.node` addon is not built in this sandbox (`Cannot find module './build/Release/secure_file.node'`). Environmental; CI builds it.
- 1 × `media-02e` erasure test: deleting a customer trips the append-only evidence guard on PostgreSQL 16.15 here. The migration (0165) and the test are untouched by this programme; the hosted PG16/PG18 jobs are the authority. **Awaiting hosted CI confirmation**; if CI also fails it is a real defect to fix, not to skip.

## Coverage notes
Authentication, authorization (role matrix, E-2 sweep), tenant isolation, consent lifecycle, localization, runtime-role manifest equality, TRUNCATE guards (migration 0193 added after a CI finding), notification delivery/retry, quality attachments (7) and handling (4), operational inbox (new review kinds) are all in the suites above.

## Not run
Backup/restore against a real provider snapshot (needs Neon, MASTER-12); full authenticated browser journeys on a running stack for every account type (no running stack/credentials in this environment).
