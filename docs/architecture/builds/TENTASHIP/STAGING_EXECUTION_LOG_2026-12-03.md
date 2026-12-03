# Staging execution record, 2026-12-03 (STG-DOC-01)

Scope: STAGING ONLY. Production was not modified. Status of the platform: **not approved for production release** (see section 9).

## 1. Identities
| Item | Value |
|---|---|
| Repository / main HEAD at execution | katohuzairu122-png/ECHOGRID-FEEDBACK-APP, `1db2283e8250227bce9b83cd739f89bef430cf05` (unchanged at report time; 0 open PRs apart from those listed in section 7) |
| Staging Neon | project `lucky-glitter-47218268`, branch `br-bold-water-aukjlvw3`, host `ep-sparkling-hall-au6p04ch`, db `neondb`, PostgreSQL 18 |
| Production Neon (not touched) | project `divine-voice-54333763` |
| Recovery snapshot | `snap-soft-water-aumlluhu` (`pre-0110-0132-staging-2026-12-03`, 46,809,088 bytes, 2026-12-03T13:06:09Z) |
| Journal | ends at 0132 (133 migrations) |

## 2. Environment identity evidence
Both databases sat at ledger 0109 before the run, so the ledger could not tell them apart. Identity was proven by (a) Neon project/branch/host reads, (b) the read-only workflow `staging-identity-check.yml` (host allow-list, db `neondb`, PG18, refuses the production fingerprint of 3 businesses): staging has 2 businesses, production 3.

## 3. Migration workflow (run 47121255677, head 1db2283, success, 13:57:33Z to 14:02:11Z)
Steps (all success): set up job; checkout; **Verify reviewed commit and confirmation**; pnpm/node setup; install; **Verify repository migration chain**; **Apply reviewed forward migrations**; **Verify staging migration state**. Range applied: 0110 to 0132. Result: staging ledger 133 rows, 216 public tables, 0 unvalidated constraints, 0 disabled triggers (read-only SQL 2026-12-03). Production ledger remained 110 rows / 3 businesses.

## 4. Deployment workflow (run 47122789394, head 1db2283, success, 14:05:46Z to 14:10:06Z)
| Step | Result |
|---|---|
| Verify reviewed commit and confirmation | success |
| Build API; Build web and cashier once (OpenNext) | success |
| Verify staging migration state (read only) | success: `133 repository migration(s) are applied (120 exact SQL hash match(es))` |
| Reject superseded staging build | success |
| Deploy API | success, Worker `echo-grid-feedback-api-staging`, version `b2276dbc-e820-4f92-8327-bdb4a19bce1a` |
| Deploy web | success, `echo-grid-feedback-web-staging`, version `5e753676-565d-4054-b180-44092aa290d8` |
| Deploy dedicated cashier Worker | success, `echo-grid-feedback-cashier-staging`, version `65b66908-0a59-47ac-91c1-4ca0ec9ecb66` |
| Staging smoke | success: API `/health` returned `{"status":"ok","service":"echo-grid-feedback-api","environment":"staging"}` at 14:09:56Z; web `/` fetched |
| Cashier staging smoke (host isolation) | success: cashier `/cashier/login` 200; manifest names the cashier app; web host `/cashier/login` is 404; `/login /signup /forgot-password /dashboard /platform` on the cashier host end at `/cashier/login` 200 |
Warnings seen (not failures): wrangler notes `CUSTOMER_EMAIL_AUTH_ENABLED` and `CUSTOMER_PASSWORD_MIN_LENGTH` are not repeated under `env.cashier-staging.vars` (the cashier origin does not serve customer auth, see STG-OBS-01); a duplicate-key bundler warning in the generated OpenNext handler.
The deployment was dispatched while main's `Typecheck & Test` was still running, on the Owner's explicit instruction.

## 5. Database verification (STG-DB-01)
13 of 133 rows differ from the current file hash: migrations 0000 to 0006, 0011, 0012, 0018 to 0021. Cause established: for all 13 the stored hash equals the SHA-256 of the **CRLF-line-ending form** of the current LF file; the files were normalized in commit `8c9d0dc` (PR #378, 2026-11-12) after the rows had been applied. SQL content is identical, only line endings differ. Drizzle decides pending work by `created_at`, not hash, so there is no runtime effect. Production holds 8 of the same rows (0, 6, 11, 12, 18, 19, 20, 21) per `docs/architecture/builds/NETWORK-15/FINAL/CF2_MIGRATION_RECONCILIATION.md`; staging additionally holds 1 to 5. Schema correspondence: PG18 clean replay passes at every PR head; staging probes show the 0001 columns present. No ledger hash was rewritten and no migration file changed. Classification: **legitimate historical normalization, no unauthorized drift, not a release blocker** (the Owner may still choose to leave it permanently documented here).

| idx | migration | stored (first 12) | LF-file hash (first 12) |
|---|---|---|---|
| 0 | 0000_yellow_lionheart | 5e30e2f12bca | a86da2793866 |
| 1 | 0001_supreme_bishop | 572b2509422c | c4eb25554fc3 |
| 2 | 0002_overconfident_spitfire | 3034f652b060 | 39ca4cbf2a3f |
| 3 | 0003_slim_speed | 31de0bbc5153 | 717da834ebe5 |
| 4 | 0004_chemical_robin_chapel | 25ef85eef791 | aaa024ce1710 |
| 5 | 0005_slimy_tempest | c807ab077ea3 | c752958ba2c5 |
| 6 | 0006_amazing_cerebro | 696ed7d789fa | 57dccfcf3240 |
| 11 | 0011_amusing_firebrand | b2a67e36c4ee | 3957425da234 |
| 12 | 0012_uneven_bloodstrike | 7e652d2bd3c5 | 564c12ff378b |
| 18 | 0018_ai_usage_log_abandoned_status | f043486327a5 | fc45180de993 |
| 19 | 0019_feedback_manual_analysis_status | ef00f1d27da2 | 6fdd1ad596b0 |
| 20 | 0020_feedback_duplicate_text_count | 027424bcac6f | 44834acfb392 |
| 21 | 0021_feedback_device_near_duplicate | 058ddea24efe | 585bc2587d3d |

## 6. Main CI failure and correction (STG-FIX-01)
Main 1db2283 `Typecheck & Test` (check 144308413967) failed at "Unit tests -- web": `kiosk-terminal.test.tsx` expected `kiosk-ready` but the screen still showed `kiosk-result-recorded`. Root cause: **test synchronization**. The result screen's 8 s auto-clear timer is set in a passive effect; the test advanced the fake clock before React flushed that effect, so the advance ran first. Reproduced 4 of 6 runs under 8-process CPU load; after the fix 10 of 10 pass under the same load; full web suite 220 files / 1807 tests pass. The component is unchanged (no product defect). Correction: PR #742 (draft). The original CI run was re-run once (run 47118135819).

## 7. Staging acceptance results
Executed: unauthenticated browser acceptance of the deployed staging web and cashier hosts (public pages in four locales, mobile width, Day/Night attribute, route protection, host isolation, API refusals, security headers), all passing. **Not executed**: every authenticated customer, business, cashier and kiosk journey (no staging test credentials or authorized test inbox were provided; real accounts and email were not created) and the ten-scenario camera matrix (**BLOCKED, PHYSICAL DEVICE REQUIRED**).

## 8. Production non-modification evidence
Production Neon ledger still 110 rows / 3 businesses; production Workers `echo-grid-feedback-api/web/cashier` last modified 2026-11-27/28 (unchanged); no production workflow was dispatched.

## 9. Observations
- STG-OBS-01: wrangler warning about unrepeated vars in `env.cashier-staging` (same pattern in `env.cashier`); cashier origin redirects customer routes, so no behavioural impact observed; confirm and tidy under a separate authorized change.
- STG-OBS-02: the only database login role on staging is `neondb_owner`, which owns every table. The runtime-role least-privilege check required by OD-17 therefore cannot be evidenced from role separation; recommend a dedicated limited runtime role before production (Owner decision).
- STG-OBS-03: the login/signup shell keeps its fixed light form panel in Night mode (the data-theme attribute switches correctly); confirm this is the intended design.
