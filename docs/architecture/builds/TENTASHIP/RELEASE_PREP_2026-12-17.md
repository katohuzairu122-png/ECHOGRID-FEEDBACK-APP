# Release preparation: everything merged since the last deployment

Status words (strict): **prepared**, not yet migrated, not yet deployed. Nothing in this document has been run.

## 1. Baseline and candidate

| Item | Value |
|---|---|
| Last deployed (staging and production) | `2803a034` (migrations through 0182 applied on both) |
| Candidate (re-pinned) | `3eac5bb3` is the tip of main at the last re-pin (the full 40-character SHA must be read from `git rev-parse origin/main` at dispatch time). It differs from `126e9d90` only by the documentation-only #959 (Community terms decision list). `126e9d90` completed a **green** CI/CD run. Earlier pins `ddd1e124` and `126e9d90` were each superseded by later merges. |
| CI on the candidate | **`3eac5bb3` was in progress at the last check; `126e9d90` (one docs-only commit earlier) is green.** The nearest earlier commit with a green CI/CD run is `ddd1e124`, but it is no longer the tip. Do nothing until the CI/CD run on the exact commit you will dispatch is green. |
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

Not included (open, unmerged at re-pin): #959 (terms decisions, docs only), #970 (D5-PAUSE-01, pause on new activity) and #971 (D5-SCREEN-01, member screen and translations). Neither adds a migration; both are dormant until a publication is marked material. Note: #964 and #966 were merged into stacked branches, not main, which is why #970 and #971 carry the same changes onto main. If #970 or #971 merge before the run, the candidate changes and must be re-pinned.

## 3. Migration

Re-checked at the re-pin (`git diff 2803a034 126e9d90 -- apps/api/drizzle`): still exactly one new migration: `apps/api/drizzle/0183_operational_inbox.sql` (two new tables, `operational_inbox_reads` and `operational_inbox_preferences`, with primary keys, check constraints and cascade foreign keys to `users`). It is **additive only**: no column changes, no data changes, no locks on existing tables beyond the foreign-key validation of two empty tables. Re-run `git diff 2803a034 <candidate> -- apps/api/drizzle` on the final commit to confirm it is still the only change.

Before the production run: take a Neon snapshot of the production branch and record its id (not taken yet). Recovery: the release is additive, so the safe rollback is to redeploy the previous commit; the two new tables can stay unused. A manual `DROP TABLE` is only needed if the Owner wants them gone.

## 4. Order of operations (every step needs the Owner's instruction and, where shown, environment approval)

1. Confirm CI/CD is green on the candidate commit and the working tree has no newer merge.
2. **Migrate staging**: workflow `migrate-staging.yml`, inputs `expected_commit` = full SHA, `confirmation` = `MIGRATE_STAGING`; approve the `staging` environment. Verify 0183 recorded and the two tables exist.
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

## 6. Risks and open items

- CI on the re-pinned candidate was still running when this was written; the earlier candidate `ddd1e124` did complete green.
- Browser verification of the new screens on deployed environments is not done.
- `wrangler.toml` still sets the old prize-era Shuffle, Badges and Drops controls to "true" (unchanged by this release; Owner decision pending).
- `api.infini-cus.com` returned 525 at last check; the workers.dev API host was healthy.
- The 12 machine-drafted locales are unreviewed; nothing here activates them.
- Statuses in the register for these items are at most **merged**; none is deployed.
