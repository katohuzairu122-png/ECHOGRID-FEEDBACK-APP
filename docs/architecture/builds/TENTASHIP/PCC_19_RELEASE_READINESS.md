# PCC-19 release readiness (PCC-OD-03 batch 4)

Status: PREPARATION ONLY. No deployment, shared migration, activation or merge was performed or authorized by this document.

## 1. Evidence (read-only, 2026-12-16)

- Journal: 179 entries on branch `claude/pcc-od04-tsh-od02` (PR #937), last `0178_platform_staff_invitations`; main has 177 entries, last 0176. Migrations 0177 `shuffle_discovery` and 0178 `platform_staff_invitations` exist only on #937 and are unmerged.
- Production (Neon `divine-voice-54333763`) and staging (`lucky-glitter-47218268`): 175 migrations applied, latest 0174 (`created_at` 1797200000002). Pending in BOTH (as of that read-only inspection, not re-read since): 0175 `customer_sanctions_tamper_evidence`, 0176 `platform_staff_grants`, and, once #937 merges, 0177 and 0178. Nothing was modified.
- Both pending migrations were rehearsed on disposable local databases and, now, on a disposable Neon branch of staging (section 1a). They have NOT been rehearsed through the drizzle runner against Neon, nor on production data.

## 1a. Migration rehearsal on a disposable Neon branch (executed 2026-12-16)

- Branch: `pcc19-rehearsal-0175-0176-2026-12-16`, id `br-shy-queen-aueufksu`, project `lucky-glitter-47218268` (the STAGING project), forked from its default branch at LSN 0/D6B0C28. The shared staging and production databases were NOT touched. The branch is still present; the Owner may delete it (deletion was not performed without instruction).
- Baseline: 175 migrations applied, latest 1797200000002 (0174); `customer_sanctions` 0 rows, no `platform_staff_grants`.
- Data preservation test: 6 synthetic sanctions rows (2 customers x warning/suspend/lift) were inserted on the branch BEFORE migrating, row digest `47823be3361da2053b8b0e4d8c4c5f98`. After 0175 the digest of the original columns is identical (6 rows, unchanged); backfill produced chain_seq 1-3 per customer, first row with null prev_hash; `customer_sanctions_chain_status` returned valid=true, entries=3 for both customers.
- 0175 applied as one transaction (16 statements), 0176 as one transaction (12 statements); both committed with no error. (Applied by statement through the Neon SQL interface, not through the drizzle runner, so the `__drizzle_migrations` bookkeeping rows were NOT written on the branch: the runner path itself is still unrehearsed.)
- Objects present afterwards: indexes `customer_sanctions_chain_uq`, `platform_staff_grants_active_uq`, `platform_staff_grants_user_idx`; all `platform_staff_grants` constraints (permission, reason and revocation checks, three foreign keys); five triggers, all enabled ALWAYS.
- Behaviour: UPDATE of a sanction refused (`CUSTOMER_SANCTIONS_IMMUTABLE (UPDATE)`); TRUNCATE refused (`CUSTOMER_SANCTIONS_TRUNCATE_DENIED`); a new sanction after migration received chain_seq 4, linked to the previous hash, chain still valid; a second active grant for the same user and permission refused by `platform_staff_grants_active_uq` (23505).
- Not covered: DELETE/UPDATE guard on `platform_staff_grants` and the revocation path (covered by the repository's integration suite on a local database, not re-run on the branch); the application test suites against the branch (no connection string was handled); a rehearsal on a copy of PRODUCTION data (staging was used to avoid copying production customer data).
- Rollback: both migrations are additive. Recovery options, in order: (1) leave the objects unused and redeploy the previous Worker; (2) restore the pre-migration snapshot/branch (take one immediately before each environment's migration); (3) a forward fix. The immutability triggers deliberately block row-level reversal of the sanctions chain; dropping the three `customer_sanctions` triggers and the added columns is possible only for the table owner and must be an Owner-authorized, audited action.

## 2. Pull requests (refreshed 2026-12-16, after the final-completion batches)

| PR | Content | Migration | State |
|---|---|---|---|
| #927 | CASHIER-CX-02 | none known | merged by the Owner |
| #928 | `claude/b2b-activation-01` | not mine, not inspected | merged by the Owner |
| #929 | PCC-18E accessibility part 1 + browser acceptance | none | merged by the Owner |
| #930 | Batch 2: composer language, E-4 rename + history, E-5 24-hour edit window (API + web) | none | merged by the Owner (final head CI 30/30) |
| #931 | Batch 3 + batches 8 and 12: E-2 sweep, REWARD-01, BDPN-FIX-03C, role-expiry tests, D-3 preparation | none | merged by the Owner (final head CI 30/30) |
| #932 | PCC-18E cross-browser acceptance record and screen-reader requirement | none | merged by the Owner |
| #933 | BDPN-FIX-03C real-browser validation (16 languages); phone overflow fix in the opening-hours rows | none | merged by the Owner (hosted CI 27/27 on head 2bc0b1ad; one runner-setup failure, one re-run) |
| #934 | E-2 role-by-role matrix (64 tests); Owner-role assignment, change and removal are Owner-only (an Admin could make themselves Owner) | none | open, mergeable; hosted CI 26/26 on head 28129569; awaits the Owner's review and rule confirmation |
| #935 | TSH-REDESIGN-01 execution-order and dependency assessment | none | merged by the Owner |
| #936 | PCC-19 refresh (documents) | none | merged by the Owner |
| #937 | PCC-OD-04 / TSH-OD-02: Shuffle discovery engine (R01 to R08, R11 to R14), staff invitations, allow-list per-key assessment, CLF/UYW assessment | 0177, 0178 (additive, local only) | draft, mergeable; hosted CI on head 2b38dc88 running at the time of writing (5 passed, 30 queued or in progress); earlier heads finished with nothing failing |

## 3. Proposed sequence (each step needs the Owner's explicit instruction naming the environment)

1. CI green on #927, #929, #930, #931 (one re-run per failed job; never skip tests). Owner merges in order #929, #930, #931, #927, merging main into each head first.
2. Neon branch of production (snapshot first), apply 0175 then 0176 there, run the migration-governance checks and a smoke of `/platform/staff` and sanction tamper-evidence; delete the branch afterwards.
3. Staging: Owner-authorized migration 0175, 0176; deploy API, then web; verify (section 5).
4. Production: same, after a fresh snapshot and a stated maintenance window.
5. Permission sync: the staff-grants table starts empty; the verified owner designation (`platform_owner_designations`) must exist before any grant UI is used. Owner issues first grants via the documented runbook, not by SQL improvisation.

## 4. Rollback

- Code: redeploy the previous Worker version (both apps); no data dependency except 0175/0176 tables, which older code ignores.
- Database: 0175 adds tamper-evidence structures and 0176 adds a new table; neither alters existing rows' meaning. Rollback is restoring the pre-migration Neon snapshot (data written after it is lost) or, if only the new table is the issue, leaving it unused. Take the snapshot immediately before each environment's migration and record its identifier.
- Controls: all new features remain behind closed controls; no activation is part of this release.

## 5. Verification checklist after each environment

- Migration table count 177 and latest 0176; `/api/v1/health` OK; Platform Console loads for the owner, support and billing roles with the expected cards; staff directory shows only to roles that hold the permission; cashier rename and history work with the re-auth proof; a post older than 24 hours refuses edit (409 `EDIT_WINDOW_CLOSED`); a JPY and a JOD amount display correctly; the public listing form shows per-field errors in en, fr, es, ar and one machine-drafted locale.
- Language verification: 16 locales ship; 12 are machine-drafted and unreviewed (no human linguistic review is claimed). `i18n-batch2-drafts --require-complete` and `scope.mjs --check` pass on every head before merge.

## 6. Known gaps and risks

- Hosted CI: green on the final heads of #930, #931, #933 and #934; #935 pending at the time of writing. Chromium, Firefox and WebKit acceptance for the platform console ran locally 15/15 (#932).
- Screen-reader checklist (`PCC_18E_SCREEN_READER_CHECKLIST.md`): 12 rows, all NOT RUN; no manual claim is made. Needs an external tester (NVDA+Firefox, VoiceOver+Safari, TalkBack+Chrome).
- E-4 and E-5 web screens exist (component-tested); no browser journey on the deployed screens (no business-dashboard or customer-community fixture).
- CLF/UYW unsupported until a storage migration (design: `REWARD_01_CLF_UYW_PRECISION_DESIGN.md`).
- D-3 runtime writes not built; allow-list is empty and awaits the Owner (`PCC_OD03_D3_ALLOWLIST_PROPOSAL.md`).
- Migration 0175/0176 runner path and application tests against Neon not rehearsed; the rehearsal branch `br-shy-queen-aueufksu` still exists.
- Earlier "Both" deployment reply was ambiguous and has not been acted on.

## 6a. Workstream classification (refreshed 2026-12-16)

Classes: **Implemented** (code exists, tested locally or in CI, not independently validated end to end), **Validated** (exercised in a real browser, real database or hosted CI beyond unit tests), **Blocked by external dependency**, **Awaiting Owner approval**. Merge, deployment and activation are separate and none has been performed for any row.

| Workstream | Class | Evidence / precise cause |
|---|---|---|
| E-4 cashier rename + history | Implemented (merged) | API integration and component tests (25 + 15); hosted CI green on #930. No browser journey on the deployed screen: Validated is not claimed |
| E-5 customer post edit + countdown | Implemented (merged) | Integration (boundary 30 s inside / 2 s outside, foreign post 404) and component tests; hosted CI green. No browser journey |
| PCC-18E accessibility (platform console) | Validated, with one Blocked part | Chromium + Firefox + WebKit 15/15 (axe WCAG 2.2 AA Day/Night, RTL, responsive). Screen-reader pass: **Blocked by external dependency** (no screen reader available; named in the checklist) |
| Staff invitations / role expiry | Validated for existing capability; extension Awaiting Owner approval | Business invitation and platform grant expiry integration tests pass. Platform-staff email invitation needs an Owner policy and a migration |
| E-2 authorization | Validated at three layers | Route sweep, role-less foreign-business test, and the 63-test role-by-role matrix (#934). Finding: Admin could self-promote to Owner; fixed in #934, **Awaiting Owner approval** of the rule |
| REWARD-01 minor units | Implemented; CLF/UYW Awaiting Owner approval | Shared table, ledger and display tests incl. JPY and JOD. CLF/UYW need a `numeric(12,4)` storage migration |
| D-3 allow-list | Implemented (preparation); Awaiting Owner approval | Registry, proposed keys and an evaluator that refuses everything while the allow-list is empty. Exact keys and the runtime write path await the Owner |
| BDPN-FIX-03C | Validated (component level), merged in #933 | 16 languages x 34 tests in Chromium (desktop and phone), Firefox and WebKit with a stubbed action; a phone overflow defect was found and fixed in #933. Not run against the deployed page or real API responses |
| Migrations 0175/0176 | Validated on a disposable Neon branch; shared environments Awaiting Owner approval | Section 1a; runner path not rehearsed; nothing applied to staging or production |
| Hosted CI on final commits | Validated | #930, #931 final heads 30/30; #933 27/27; #934 26/26; #935 pending |
| TSH-REDESIGN-01 | Assessment only; Awaiting Owner approval | `TSH_REDESIGN_01_EXECUTION_ORDER_ASSESSMENT.md`: 9 Owner decisions before the blocks start |

## 6b. Refreshed classification (2026-12-16, after PCC-OD-04)

Eight distinct levels. A level is claimed only with its evidence; a higher level never implies a lower one, and an incomplete workstream is never listed as production-ready. "Yes" means evidence exists in this repository; "No" means not achieved; "n/a" means the level does not apply.

Levels: **L1** implementation complete; **L2** local validation complete; **L3** hosted CI verified (final head); **L4** merge ready; **L5** migration rehearsed (real runner on an isolated Neon branch); **L6** staging ready; **L7** production deployment ready; **L8** activated and operational.

| Workstream | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 | Precise limiting factor |
|---|---|---|---|---|---|---|---|---|---|
| Owner-role authority (#934) | Yes | Yes (64 tests) | Yes (26/26 on 28129569) | Yes, awaiting Owner review | n/a (no migration) | No | No | No | Owner must confirm the rule and merge; deployment not authorized |
| Merged work #927 to #936 | Yes | Yes | Yes | Merged | 0175/0176: statement-level on a Neon branch only | No | No | No | Not deployed; shared migration 0175/0176 not authorized |
| Migrations 0175, 0176 | Yes | Yes | Yes | Merged | Partly: applied by statement on a disposable Neon branch; the drizzle runner path is NOT rehearsed there (Neon host not reachable from the build environment) | No | No | No | Owner instruction naming the environment; snapshot; runner rehearsal |
| Shuffle discovery engine (#937) | Yes | Yes (API unit and integration, web component tests, i18n gates) | Pending on head 2b38dc88 | No: CI pending, Owner review needed | No: 0177 applied to local disposable databases only | No | No | No: control `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` is off and absent from `wrangler.toml` | Open Owner decisions (entitlement reuse, disclosure wording, legal L-1 to L-6); no browser, RTL or Day/Night pass on the discovery screens; 12 locales machine-drafted and unreviewed; no navigation links by design; prize-era Shuffle/Badges/Drops controls are still "true" in `wrangler.toml` |
| Prize-era Shuffle containment (R01) | Yes | Yes | Pending (#937) | No | n/a | No | No | n/a | State changes answer 409 `SHUFFLE_PRIZE_RETIRED`; historical records preserved; awaits merge and the Owner's decision on the production controls |
| Staff invitations (OD04-D) | Yes (API only) | Yes (7 integration tests) | Pending (#937) | No | No: 0178 local only | No | No | No | No web screens, no email delivery (no provider authorized), no role expiry; migration after 0177 needs Owner authorization |
| D-3 configuration allow-list | Preparation only (decision function; allow-list EMPTY) | Yes | Yes (merged) | Merged | n/a | No | No | No | Runtime write path not built; awaits the Owner's key selection (`PCC_OD03_D3_ALLOWLIST_PROPOSAL.md` section 2A) |
| REWARD-01 minor units (JPY, JOD, KWD) | Yes | Yes | Yes (merged) | Merged | n/a | No | No | No | Not deployed |
| CLF/UYW | No (assessment and rehearsal only) | Rehearsed locally: data preserved, application incompatible without code first | n/a | n/a | No | No | No | No | Three Owner-authorized steps in `PCC_OD04_E_CLF_UYW_PRECISION_ASSESSMENT.md`; code must precede the migration |
| Platform Console departments and overviews | Yes | Yes | Yes (merged) | Merged | n/a | No | No | No | Not deployed; discovery card is in #937 |
| PCC-18E accessibility | Yes | Yes (Chromium, Firefox, WebKit 15/15) | Yes (merged) | Merged | n/a | No | No | No | Human screen-reader pass NOT RUN (external requirement); no fixtures yet for the business dashboard, Customer Community, loyalty, cashier or Shuffle screens (Group 5) |
| BDPN-FIX-03C | Yes | Yes (16 locales, 3 engines, stubbed action) | Yes (merged) | Merged | n/a | No | No | No | Not run against the deployed page |
| TSH-REDESIGN-01 | Assessment only | n/a | Yes (merged) | Merged | n/a | n/a | n/a | n/a | Nine Owner decisions before any build block |
| I18N-GOV-02 and QUALITY-01 | No (recorded only) | n/a | n/a | n/a | n/a | n/a | n/a | n/a | Queued; not started |

Platform-wide: L6, L7 and L8 are **No** for every workstream. Nothing has been deployed to staging or production by this programme, no shared-database migration has been run, and no feature has been activated.

Deployment-readiness blockers, all outside the code: Owner instruction naming each environment; pre-migration snapshots; a real Neon runner rehearsal of 0175 to 0178 (needs the Neon network path); the Owner's decisions listed above; an external screen-reader pass; human review of the 12 machine-drafted locales (never claimed).

## 7. Release readiness verdict (refreshed 2026-12-16)

Merged: #927 to #936. Open: #934 (CI 26/26, mergeable, awaits the Owner) and #937 (draft, CI running). Deployment authorized: NO. Shared-database migration authorized: NO. Activation authorized: NO. Production activated: NO.

NOT READY to deploy: pending migrations 0175 and 0176 (and 0177, 0178 once merged) have not been through the drizzle runner against Neon, the Shuffle discovery and staff-invitation work is unmerged, and the external accessibility and linguistic reviews have not happened. READY to begin section 3 step 1 on the Owner's instruction. See section 6b for the per-workstream levels.
