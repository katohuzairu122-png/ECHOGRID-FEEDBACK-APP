# Release preparation: migrations 0137-0149 and deployment (PREPARATION ONLY, NOTHING EXECUTED)

Date: 2026-12-05. Owner instruction: "PREPARE FOR MIGRATION AND DEPLOYMENT". Per CLAUDE.md and D-12, no shared-database migration, deployment or feature activation happens without a separate explicit Owner instruction naming the environment. Everything below is read-only evidence or an unexecuted plan.

## 1. Read-only preflight evidence (2026-12-05 ~20:10 UTC)
| Item | Staging (`echo-grid-staging`, `lucky-glitter-47218268`, branch `br-bold-water-aukjlvw3`) | Production (`echo-grid-production`, `divine-voice-54333763`, branch `br-blue-paper-atrcoge1`) |
|---|---|---|
| `drizzle.__drizzle_migrations` rows | 137 (0000-0136) | 137 (0000-0136) |
| Pending vs repo journal (150 = 0000-0149) | 13 migrations, 0137-0149 | 13 migrations, 0137-0149 |
| Newest restore point | `snap-plain-mouse-auwyyzf8` pre-0133-0136 (2026-12-04) | `snap-lively-wildflower-atprmktl` pre-b2b-permission-repair (2026-12-05 10:32Z) |
| Restore point taken for 0137? | NO | NO |
| History retention | 86400 s | 21600 s (6 h: do not rely on point-in-time recovery; take a snapshot) |
Queries were `SELECT` only. Cloudflare Worker versions, runtime-role state and secrets were NOT checked in this pass (step 1 of section 4).

## 2. Repository state
- `main` includes COM-LIVE-09..13, 24, 25 (#777, #779, #781, #784, #785). Migrations 0137-0149 are on `main`.
- Customer web UI + integrated acceptance: PR #786, marked ready by the Owner, NOT merged at the time of writing; CI on merge head `199ec742`: 28 of 30 checks green, 2 running.
- The web UI is not required by the migrations but is by the feature; decide whether it ships in this release.

## 3. Migration manifest (all additive; 15 new tables)
0137 profiles/follows/blocks, 0138 customer posts + revisions, 0139 likes, 0140 comments (one-level trigger), 0141 content reports, 0142 reshares, 0143 business reviews (verified-purchase trigger), 0144 reports review subject (new column, widened check), 0145 TRUNCATE denial, 0146 review responses (new column, widened check, verify trigger), 0147 customer media (guard trigger), 0148 journey shares, 0149 notifications + preferences.
No data backfill, no existing table dropped or rewritten; `community_content_reports` gains two nullable columns and a replaced CHECK. Expected lock impact: brief, tables are new.
**Rollback evidence (new, not executed):** `rollback/0137_0149_rollback.sql`. Verified locally on a disposable PostgreSQL 16 with all 150 migrations applied: rollback leaves the 8 pre-existing community tables and no new objects, and 0137-0149 re-apply cleanly afterwards. Rollback destroys all community social data; the primary recovery is the restore point. Rollbacks for 0133-0136 were not authored in this pass (already applied on both environments).

## 4. Ordered plan (staging first; every step needs the Owner's go naming the environment)
1. Read-only re-check: ledger head, Worker versions, runtime-role state, `scripts/check-migrations-current.mjs`.
2. Restore point: Neon snapshot of the target branch, record id and time. Staging then production. Do not proceed without it.
3. Apply 0137-0149 through the governed workflow (`migrate-staging.yml`, later `migrate-production.yml`: input `expected_commit` = full main SHA reviewed, confirmation `MIGRATE_PRODUCTION`, production environment gate).
4. Runtime role: regenerate (`node scripts/runtime-role/generate.mjs`) and apply the provision SQL, then the verify SQL; new tables are in the manifest.
5. Deploy API and web (`deploy-staging.yml`, later `deploy-production.yml`; Owner approves the gate). All seven community controls, `NETWORK_FEED_ENABLED`, `TENTASHIP_*` stay unset.
6. Smoke test with controls off: every social route answers the generic 404 or off state, People tabs absent, existing customer/business/cashier flows unchanged.
7. Production only after staging is reviewed, on a separate instruction. Activation of any control is a separate Owner instruction per control and environment.

## 5. Preconditions the Owner must settle
- Merge #786 (or decide to ship without it) and confirm CI on the final `main` head.
- Open decisions that should be ruled before ACTIVATION (not before migration): moderation model and appeals, AMD-COM-03 erasure treatment, pending-post cap, media allowances, minimum review length, AMD-COM-05/06/07/08.
- Known gap that matters for activation: anonymized customers' community content is HIDDEN but not ERASED, and media bytes are not deleted (COM-LIVE-25b, needs migration 0150 and an operator step). Do not activate customer posts or media in production before this is ruled.
- Not built: Reviews-writing and Platform-feedback UI; no real-browser acceptance of Day/Night, mobile/desktop or RTL.

## 6. Status words
Migrations 0137-0149: implemented, tested (local disposable DB, hosted CI on PR branches), NOT applied to staging or production. Deployment: not deployed. Controls: not activated.
