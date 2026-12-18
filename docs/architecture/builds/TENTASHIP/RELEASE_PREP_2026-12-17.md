# Release preparation: everything merged since the last deployment

Status words (strict): **prepared**. Staging migrations 0183-0185 were applied by the governed run `50197937313` at `1eb2b011` (186 repository migrations applied). Staging code is not yet deployed, production is untouched, and no production snapshot has been taken at the time of this re-pin.

## 1. Baseline and candidate

| Item | Value |
|---|---|
| Last deployed (staging and production) | `2803a034` (migrations through 0182 applied on both) |
| Candidate (re-pinned 2026-12-18) | `90fca3dfba346a173e3a357b655d44a5c8da6804` (tip of main at this re-pin; read `git rev-parse origin/main` at dispatch time). Adds to the earlier list: #972 (runbook), #973 (release hold record), #976 (CL-02: partner capability enrollment control on in staging only), #977 (CL-03: staff invitation email), #974 (CG-01: provisional legal content, governed provisional publication workflow), #975 (CL-01: automatic `APP_VERSION`, governed runtime-role provisioning workflow), #978 (CL-04: customer mutating-route sweep), #979 (Master Development Override record), #980 (CL-04: hono 4.13.27 and semver overrides). No further migration. |
| CI on the candidate | CI/CD run `50242554721` on `90fca3df` completed with success (read 2026-12-18). Re-check the run on the exact commit you dispatch. |
| Re-pin rule | If any further pull request merges, the candidate changes. Use the newest main commit whose CI is green and re-read section 3. |

The workflows below pin a full 40-character commit and require the same commit as the run's HEAD (production deployment also requires it to be the current tip of main), so a stale value fails safely. Re-pin again if #970 or #971 (below) or any other pull request merges before the run.

## 2. What is in the release (19 merged commits since the baseline)

| PR | Feature | Database | Runtime effect |
|---|---|---|---|
| #942 | QUALITY-01 batch 5: cashier PWA report panel | none | cashier app |
| #945 | PROFILE-FIX-01: first listing save, 409 reasons | none | API and web |
| #946, #950 content | BN-DESIGN-01: Business Network visual refresh | none | web, presentation only |
| #947 | NAV-UI-02: compact navigation, short language codes | none | web |
| #948, #949, #951 | NOTIFY-01B.1/B.2/C.1: admin and owner activity indicators | none | API and web |
| #952 | NOTIFY-01D: confirmed one-time welcome gift | none | API and web |
| #953 | NOTIFY-01E: persistent operational inbox, preferences | **0183** | API and web |
| #954 | NOTIFY-01F: combined acceptance test and workflow | none | CI only |
| #955 | TEAM-FIX-01: team access change fix (the 500 on Save access) | none | API and web |
| #956 | LOY-CAM-UI: business customer account workspace | none | web |
| #957, #958, #961, #962 | PCA-01..08: Partner Program workspace, readiness, offer drafts, attribution preview (proposed v2 architecture, guarded) | none | API and web, behind existing guards |
| #960 | DAY-SOFT-01: softer Day theme neutrals | none | web |
| #965 | PCA-02: business exit assessment, independent review, governance boundary (Partner Program, guarded) | none | API and web, behind existing guards |
| #963 | D5-ACCEPT-01: an active member can accept a new Community terms version | none | API; dormant (Community terms are unpublished, joining stays closed) |

Added since the first pin (all merged, none deployed): #959 (terms decisions, docs only), #968 PCA-02-FINAL (operator-only exit authorization and cohort, migration **0184**), #969 PCA-03-FINAL (versioned capability consent and participation lifecycle, migration **0185**, control `PCA_CAPABILITY_ENROLLMENT_ENABLED`), #970 D5-PAUSE-01 (pause on new Community activity after a material terms version; dormant until a publication is marked material) and #971 D5-SCREEN-01 (member screen and translations). Note: #964 and #966 were merged into stacked branches, not main, which is why #970 and #971 carry the same changes onto main.

## 3. Migration

Re-checked at this re-pin (`git diff 2803a034 90fca3df -- apps/api/drizzle`: still only `0183`, `0185`, `0184` and their snapshots and journal entry): **three** new migrations, all additive (only `CREATE TABLE`, indexes, foreign keys, functions and triggers; no column change, no data change, no `INSERT`/`UPDATE`/`DELETE`):

| Migration | Adds | Notes |
|---|---|---|
| `0183_operational_inbox` | `operational_inbox_reads`, `operational_inbox_preferences` | cascade foreign keys to `users` |
| `0184_business_exit_governance` | `business_exit_policies`, `_evidence`, `_occurrences`, `_cohort` | immutable-history triggers; TRUNCATE denial is `ENABLE ALWAYS`; no rows seeded, no runtime grants |
| `0185_partner_capability_enrollment` | `partner_capability_terms`, `partner_capability_applications` | immutable-history triggers; TRUNCATE denial is `ENABLE ALWAYS`; no terms or applications seeded |

Re-run `git diff 2803a034 <candidate> -- apps/api/drizzle` on the final commit to confirm these are still the only changes.

Runtime-role scripts changed (`apps/api/scripts/runtime-role/provision-runtime-role.sql`, `runtime-role-manifest.json`, `verify-runtime-role.sql`, plus a `gate2-tenant-reference-precheck.mjs` line) to cover the new tables. The migrate workflows do **not** run them: applying the grants is a separate migrator step, needs its own Owner instruction, and is not required for the tables to exist. Until it is done the application role has no access to the 0184/0185 tables, which is the safe state; the new Partner Program endpoints are disabled by default and cannot reach them.

Before the production run: take a Neon snapshot of the production branch and record its id (not taken yet). Recovery: the release is additive, so the safe rollback is to redeploy the previous commit; the six new tables (0183 to 0185) can stay unused. A manual `DROP TABLE` is only needed if the Owner wants them gone.

## 4. Order of operations (every step needs the Owner's instruction and, where shown, environment approval)

1. Confirm CI/CD is green on the candidate commit and the working tree has no newer merge.
2. **Migrate staging**: workflow `migrate-staging.yml`, inputs `expected_commit` = full SHA, `confirmation` = `MIGRATE_STAGING`; approve the `staging` environment. Verify 0183, 0184 and 0185 are recorded and the six tables exist.
3. **Deploy staging**: `deploy-staging.yml`, `expected_commit` = same SHA, `confirmation` = `DEPLOY_STAGING`; approve `staging`. Run the smoke list in section 5.
4. **Migrate production**: `migrate-production.yml`, `confirmation` = `MIGRATE_PRODUCTION`; approve `production`. Verify as in step 2.
5. **Deploy production**: `deploy-production.yml`, `confirmation` = `DEPLOY_PRODUCTION_RELEASE`; approve `production`. Provenance is recorded by the workflow.
6. Record the commit, run ids and results in `FOLLOW_UP_SCHEDULE.md` (statuses: deployed only after the run succeeds; activated and accepted only on the Owner's word).

Migration before deploy on each environment, because the new API reads the new tables.

## 5. Verification after each environment

- Health endpoint answers and the deployed commit matches.
- Sign in as a business owner: Team page opens, **Save access on an invited person** works or shows a clear message (TEAM-FIX-01).
- Platform admin and business owner see the notification inbox and can mark read and set preferences (needs 0183).
- Business Network pages, navigation, and Day theme render (no layout break; Day background is calmer).
- Cashier app opens and the report panel loads.
- Partner Program workspace opens only for its permitted roles.
- Confirm no feature control changed: Community stays closed (no approved terms published), randomized-reward controls untouched.
- `PCA_CAPABILITY_ENROLLMENT_ENABLED` is not set in `wrangler.toml`, so capability enrollment stays closed; the Partner Program capability endpoints answer as disabled.

## 6. Risks and open items

- CI on the re-pinned candidate `90fca3df` is green (run `50242554721`). Re-pin once more if anything else merges.
- Browser verification of the new screens on deployed environments is not done.
- `wrangler.toml` still sets the old prize-era Shuffle, Badges and Drops controls to "true" (unchanged by this release; Owner decision pending).
- `api.infini-cus.com` returned 525 at last check; the workers.dev API host was healthy.
- The 12 machine-drafted locales are unreviewed; nothing here activates them.
- Statuses in the register for these items are at most **merged**; none is deployed.

## 6. Sequence under TENTASHIP-OD-MASTER-01 (CL-05)

1. Staging: migrations 0183-0185 already applied (run `50197937313`). Deploy `90fca3df` with `deploy-staging.yml` (`DEPLOY_STAGING`).
2. Staging: runtime-role provisioning with `provision-runtime-role.yml` (`PROVISION_RUNTIME_ROLE_STAGING`), then smoke tests.
3. Staging: optional provisional Community terms with `publish-prelaunch-legal.yml` (`PUBLISH_PRELAUNCH_LEGAL_STAGING`).
4. Production: create and verify a recoverable Neon snapshot BEFORE any production migration. Preserve branch `br-shy-queen-aueufksu`.
5. Production: `migrate-production.yml` (`MIGRATE_PRODUCTION`), `provision-runtime-role.yml` (`PROVISION_RUNTIME_ROLE_PRODUCTION`), `deploy-production.yml` (`DEPLOY_PRODUCTION_RELEASE`), restricted smoke tests with designated test accounts. No public onboarding.
