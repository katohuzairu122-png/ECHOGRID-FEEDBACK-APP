# PCC-19 release readiness (PCC-OD-03 batch 4)

Status: PREPARATION ONLY. No deployment, shared migration, activation or merge was performed or authorized by this document.

## 1. Evidence (read-only, 2026-12-16)

- Journal: 177 entries, last `0176_platform_staff_grants`.
- Production (Neon `divine-voice-54333763`) and staging (`lucky-glitter-47218268`): 175 migrations applied, latest 0174 (`created_at` 1797200000002). Pending in BOTH: 0175 `customer_sanctions_tamper_evidence`, 0176 `platform_staff_grants`. Nothing was modified.
- Both pending migrations were rehearsed on disposable local databases (`it_rr3` + 0176 applied; integration suites pass). They have NOT been rehearsed on a Neon branch of production; that rehearsal is the first step below.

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

## 7. Release readiness verdict

NOT READY to deploy: CI unverified, no merge, no Neon rehearsal of 0175/0176. READY to begin step 1 on the Owner's instruction.
