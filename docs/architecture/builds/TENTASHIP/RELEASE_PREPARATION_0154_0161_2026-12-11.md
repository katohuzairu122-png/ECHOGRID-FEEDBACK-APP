# Release preparation: migrations 0154-0161 and consolidated deployment (PREPARATION ONLY, NOTHING EXECUTED)

Date: 2026-12-11. Owner directive: "COMMUNITY-SCREEN FINAL RELEASE READINESS". Per CLAUDE.md, no merge, shared-database migration, deployment or feature activation happens without a separate explicit Owner instruction naming the environment. Everything below is evidence and a plan. Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted.

## 1. Correction to the requested range
The directive names 0155-0161. The pending range on BOTH shared databases is **0154-0161 (8 migrations)**: migration `0154_network_post_image` (CP2 post images, #831, merged) was never applied anywhere shared. Applying 0155-0161 alone is impossible (Drizzle applies by journal order); the real step takes the ledger from 154 to 162.

## 2. Read-only preflight evidence (2026-12-11, `SELECT` only; nothing written)
| Item | Production (`divine-voice-54333763`, `br-blue-paper-atrcoge1`) | Staging (`lucky-glitter-47218268`, `br-bold-water-aukjlvw3`) |
|---|---|---|
| `drizzle.__drizzle_migrations` rows / last `created_at` | 154 / 1796755770069 (= 0153) | 154 / 1796755770069 (= 0153) |
| Pending vs repository journal (162 entries, 0000-0161) | 8: 0154-0161 | 8: 0154-0161 |
| New tables already present | none (0 of 6 probed); `image_asset_id` column absent | not probed beyond the ledger |
| Rows in tables the migrations alter | `network_post_revisions` 0; `consent_grants` 2 | not probed |
| Newest restore point | `snap-round-hall-atgj4zqx` pre-billing-unlock (2026-12-10 03:24Z) | not listed in this pass |
| Restore point for 0154-0161 | **NONE: must be taken immediately before** | NONE |

Journal `when` values are strictly increasing through 0161 (no ordering trap). Nothing was changed on either database.

## 3. Migration manifest (all additive except two replaced CHECK constraints and three replaced trigger functions)
| idx | Migration | Effect | Notes |
|---|---|---|---|
| 154 | network_post_image | nullable `network_post_revisions.image_asset_id`, `business_assets.kind` CHECK widened (+`post_image`), `network_revision_guard()` replaced | new image control `COMMUNITY_POST_IMAGES_ENABLED` absent = closed |
| 155 | legal_center_governance | 3 tables (`legal_documents`, `_versions`, `_events`), guards, no-truncate triggers; seeds document SLUGS only (no text, nothing published) | |
| 156 | legal_acceptance_purposes | `consent_grants_purpose_check` replaced with a WIDER set | existing 2 rows satisfy it; no data change |
| 157 | business_agreement_acceptances | 1 table | |
| 158 | privacy_rights_requests | 1 table | |
| 159 | community_screening | 2 tables (policies, decisions), append-only guards | |
| 160 | community_publication | 4 tables; `network_post_revisions` +`decision_basis` (NOT NULL DEFAULT 'human'), +`publication_decision_id`; evidence CHECKs replaced; `network_revision_guard()` and `network_post_guard()` replaced | existing revision rows (0 in production) default to `human` |
| 161 | community_moderation | 4 tables (reports, notices, appeals, appeal decisions) with reviewer-separation and tenant triggers | |

Expected lock impact: brief. Only `network_post_revisions` (0 rows in production) and `consent_grants` (2 rows) are altered; everything else is a new table. No data backfill, no table dropped or rewritten.

## 4. Rehearsal evidence (disposable local PostgreSQL 16; not a shared environment)
| Check | Result |
|---|---|
| Build a database at ledger 154 (0000-0153 applied) then apply 0154-0161 sequentially, `ON_ERROR_STOP` | PASS, no error (about 1 s) |
| Schema after that upgrade vs a clean replay of all 162 migrations (`pg_dump -s`) | IDENTICAL (differences only in a scratch ledger table the rehearsal added) |
| Rollback script `rollback/0154_0161_rollback.sql` (single transaction) on the upgraded database | PASS |
| Schema after rollback vs the schema at ledger 154 | IDENTICAL (first attempt found `network_post_guard()` was not restored; script fixed; second run identical) |
| Re-apply 0154-0161 after rollback | PASS |
| Rollback guard on a database that holds appeal and notice rows | REFUSES with a clear error, data untouched (`rollback.allow_data_loss=on` is required and must be an Owner decision) |
| Hosted CI `PG18 clean replay and read-only security catalog` on the PR head | see section 8 |

Runtime database role: `scripts/runtime-role` manifest, provision and verify SQL already cover all 15 new tables (checked by name). The provisioning SQL must be run after the migration (section 6, step 5).

## 5. Compatibility
- **Order is migrate first, then deploy.** The new API reads the new tables (notices, reports, appeals, decisions); deployed against the old schema those routes would fail. The old API on the new schema is unaffected (additive; defaults keep `human` publication).
- Direct publication needs migration 0160 AND `COMMUNITY_DIRECT_PUBLICATION_ENABLED`; with the control absent every post goes through human approval exactly as today. Proven live: the journey in section 7 ran with the control absent.
- Compatibility contracts, identifiers and legal references are untouched (brand policy).

## 6. Ordered plan (staging first; every step needs the Owner's go naming the environment)
1. Read-only re-check of ledger head, Worker versions and runtime-role state; `node apps/api/scripts/check-migrations-current.mjs`.
2. Owner merges #861 (and decides the other open PR, section 9). Confirm CI on the final `main` head.
3. **Restore point**: Neon snapshot of the target branch (production history retention is short, so do not rely on point-in-time recovery). Record id and time. Staging, then production. Do not proceed without it.
4. Apply through the governed workflow (`migrate-staging.yml`, later `migrate-production.yml`: input `expected_commit` = full `main` SHA reviewed, confirmation `MIGRATE_PRODUCTION`, production environment gate). It runs `db:check`, `db:migrate`, `db:verify:production`.
5. Runtime role: regenerate and apply the provision SQL, then the verify SQL.
6. Deploy API and web (`deploy-staging.yml`, later `deploy-production.yml`; Owner approves the gate). Staging deploy of 2026-12-09 failed at the cashier smoke check (naming); the fix (#824) is on `main` but has not yet run on staging, so expect to confirm it.
7. Smoke test with the new controls absent (section 10). Production only after staging is reviewed, on a separate instruction.
8. Rollback ladder: (a) redeploy the previous Worker versions (the schema is additive, the old API ignores it); (b) logical rollback script, only on an empty-data database; (c) Neon restore from the step 3 snapshot (loses writes after it; Owner decision).

## 7. Verification of the Community moderation journey (local, disposable database)
Live API plus real Chromium, 7 of 7 passing (WEB-04): owner post, one platform approval, customer report, moderator removal, business notice, appeal, independent overturn and restore. Negative and isolation checks listed in FOLLOW_UP_SCHEDULE.md (WEB-04-2). One defect found and fixed (lost audit rows on report confirm, dismiss and hide).

## 8. Repository state
See the PR #861 record: exact head, hosted checks and the diff against `main` are stated in the final report and in FOLLOW_UP_SCHEDULE.md (WEB-04-CI). `main` (d8f6cca6) holds WEB-01 only: the Owner's merges of #859 and #860 went into their stacked base branches. #861 carries WEB-02, WEB-03 and WEB-04 as one change, and every file from the stacked branches is present in it (no deletions against `main`).

## 9. Inventory: completed work on `main` not yet deployed (34 commits since the last production deploy `305bd376`, 2026-12-09)
| Area | PRs | Migration | State of its control on deploy |
|---|---|---|---|
| Community screening, direct publication (build), reports, notices, appeals, publication states, rules checklist | #850, #853, #855, #856, #858 (+ #861) | 0159-0161 | `COMMUNITY_DIRECT_PUBLICATION_ENABLED` absent = off; `COMMUNITY_SCREENING_ENABLED` absent = off. **Reports, notices and appeals ride the existing Feed and business-distribution controls, which are already "true" in production** |
| Moderator report and appeal queues | #861 | none | platform administrators only (`network:moderate`) |
| Legal Center 01A-01I (data model, public centre, admin console, acceptance, loyalty disclosure, agreement acceptance, preferences, translation status) | #839-#848 | 0155-0158 | `LEGAL_ACCEPTANCE_ENABLED` absent = off; no legal text is published (slugs only) |
| Post images | #826, #828, #831 | 0154 | `COMMUNITY_POST_IMAGES_ENABLED` absent = closed |
| Fixes | #826, #827, #829, #824 | none | take effect on deploy |
| I18N-GLOBAL draft catalogues (12 offline locales) | #823, #830, #833, #834, #836, #837 | none | not live locales: only en, fr, es, ar are served; drafts are machine-assisted and NOT legally approved |
| Docs and records | #825, #835, #838, #843, #845, #849, #851, #852, #854 | none | |

Not on `main`: #857 (CUSTOMER-FLOAT-ANDROID-01, native floating card, open, not draft). It is separate from this release and is not assessed here.

## 10. Controls and posture on deploy (nothing is activated by this release)
- Not set anywhere, therefore closed: `COMMUNITY_DIRECT_PUBLICATION_ENABLED`, `COMMUNITY_SCREENING_ENABLED`, `COMMUNITY_POST_IMAGES_ENABLED`, `LEGAL_ACCEPTANCE_ENABLED`.
- `apps/api/wrangler.toml` is unchanged since the last production deploy. Already "true" there (earlier Owner decisions, unchanged here): `NETWORK_FEED_ENABLED`, `NETWORK_BUSINESS_PUBLISHING_ENABLED`, `NETWORK_BUSINESS_DISTRIBUTION_ENABLED`, `CUSTOMER_EMAIL_AUTH_ENABLED`, community membership controls, `TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED`.
- Smoke test with the new controls absent: no automatic publication; posts still need a platform approval; Report Post, Notices and the moderator queues are the only new live surfaces (they are not behind a separate control: see blocker B5).

## 11. Outstanding blockers and decisions (Owner)
- B1 Owner merges #861 after the final hosted check passes.
- B2 Restore point before 0154-0161 is not taken (taking it is a shared-system action needing your instruction).
- B3 Staging migration and deploy not done; the 2026-12-09 staging deploy failure (smoke naming) is fixed on `main` but unproven.
- B4 Not built, need a ruling: reinstatement route, business-user reporters, registered-contact notices.
- B5 Report Post, Notices and the queues have no independent control. Decide whether to accept that they follow the Feed controls on deploy, or ask for a small gating control before release.
- B6 Legal text, community terms and thresholds are not approved; draft-locale copy is not legally approved. All remain inactive. The moderator console is English-only.
- B7 No live mobile run and no browser run of the 10-reports-a-day limit (covered by PostgreSQL integration tests).
- B8 The customer report is recorded in `business_post_reports` but not in `audit_log` (by design: reporter confidentiality); confirm that is acceptable.
