# PCC-19 release readiness (PCC-OD-03 batch 4)

Status: PREPARATION ONLY. No deployment, shared migration, activation or merge was performed or authorized by this document.

## 1. Evidence (read-only, 2026-12-16)

- Journal: 177 entries, last `0176_platform_staff_grants`.
- Production (Neon `divine-voice-54333763`) and staging (`lucky-glitter-47218268`): 175 migrations applied, latest 0174 (`created_at` 1797200000002). Pending in BOTH: 0175 `customer_sanctions_tamper_evidence`, 0176 `platform_staff_grants`. Nothing was modified.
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

## 2. Open pull requests and what each carries

| PR | Content | Migration | State |
|---|---|---|---|
| #927 | CASHIER-CX-02 | none known; will conflict with batch 3 on `CURRENCY_EXPONENTS` (resolve by taking batch 3's table) | draft, CI pending |
| #929 | PCC-18E accessibility part 1 + browser acceptance | none | draft, CI pending |
| #930 | PCC-OD-03 batch 2: composer language, E-4 cashier rename + history, E-5 24-hour edit window | none | draft, CI pending |
| #931 | Batch 3: E-2 sweep, REWARD-01, BDPN-FIX-03C | none | draft, CI pending |
| #928 | `claude/b2b-activation-01` | not inspected | not mine |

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

- Hosted CI for all four PRs is pending; Firefox and WebKit accessibility runs happen only in the hosted workflow.
- Screen-reader checklist (`PCC_18E_SCREEN_READER_CHECKLIST.md`): 12 rows, all NOT RUN; no manual claim is made.
- No web UI yet for E-4 rename and E-5 customer edit countdown (API only).
- CLF/UYW unsupported until a storage migration.
- D-3 runtime writes not built; allow-list awaits the Owner (see `PCC_OD03_D3_ALLOWLIST_PROPOSAL.md`).
- Earlier "Both" deployment reply was ambiguous and has not been acted on.

## 6a. Workstream classification (2026-12-16, after final-completion batches)

| Workstream | Class | Evidence / precise cause |
|---|---|---|
| E-4 cashier rename + history (API + web) | Implemented; locally tested | Component 25/25, action 15/15; no browser journey (no business-dashboard browser harness exists) |
| E-5 customer post edit (API + web) | Implemented; locally tested | Integration incl. boundary and foreign post; no browser journey (no customer-community harness) |
| PCC-18E accessibility | Partly validated | Chromium axe on platform pages passed in CI (#929 merged). Firefox/WebKit ran in hosted CI only. Screen-reader pass: BLOCKED by an external dependency (no screen reader in this environment) |
| Staff invitations / role expiry | Validated for existing capability | Business team invitations and platform grant expiry already exist; new expiry/duplicate/cross-business tests pass. Platform-staff EMAIL invitation: awaiting Owner policy approval |
| E-2 authorization | Validated at two layers | Route sweep + role-less foreign-business test. Extended role-by-role cases not added in this pass |
| REWARD-01 minor units | Implemented; locally tested | Shared table, display, ledger tests incl. JPY and JOD. CLF/UYW: awaiting Owner approval of a storage migration |
| D-3 allow-list | Proposal only | Awaiting Owner selection of exact keys; no runtime-write code |
| BDPN-FIX-03C | Implemented; Validated (component-level browser run) | Component and mapping tests; 16-catalogue gate; real-browser run of the hydrated form in 16 languages on Chromium (desktop, phone), Firefox, WebKit with a stubbed action; a phone overflow defect was found and fixed. Not run against the deployed page or real API (needs a business-dashboard fixture) |
| Migrations 0175/0176 | Rehearsed on a disposable branch | Section 1a; not applied to shared environments |
| Hosted CI on final commits | Pending / verify per PR | #930 final head green at time of writing; #931 re-running |

## 7. Release readiness verdict

NOT READY to deploy: CI on final commits unverified, nothing merged, runner-path rehearsal outstanding. READY to begin step 1 on the Owner's instruction.
