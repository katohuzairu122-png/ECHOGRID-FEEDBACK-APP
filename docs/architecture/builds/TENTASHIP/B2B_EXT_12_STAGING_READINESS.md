# B2B-EXT-12 staging readiness record (read-only)

Date: 2026-12-20. Authorization: Owner message "B2B-EXT-12". Scope executed: read-only verification of the shared databases and the repository. Nothing was written to any shared database, no workflow was dispatched, nothing was deployed, no control was activated.

## 1. Migration status (the premise is already satisfied)
Migrations 0150-0152 (B2B catalogue, contacts, inquiry threads) are part of the Drizzle chain and were applied with the governed releases (MASTER-12-01 recorded 194 applied at `b1622f18`; staging deployed again at `675a2139`). Read-only check on 2026-12-20 (ledger count, table existence):

| Database | Ledger entries | b2b_commercial_listings / profiles / inquiries / inquiry preferences | B2B rows |
|---|---|---|---|
| staging | 194 (0000-0193, equals the repository) | present | 0 inquiries, 0 participations, 0 active terms |
| production | 194 | present | 0 listings, 0 inquiries, 0 participations, 0 active terms |

Main is `ff4ee910` and carries no migration after 0193, so a `migrate-staging` run would apply nothing. The earlier register wording "migrations 0150-0152 not confirmed on any shared database" is superseded by this record. No migration workflow is needed for B2B-EXT-12.

## 2. Schema safety on staging (read-only)
6 non-internal triggers on `b2b_messages`, `b2b_inquiries` and `audit_log` (immutability/history), 102 constraints and 13 indexes on the B2B commercial tables, 5 subscription plans.

## 3. Findings
- **B2B-EXT-12-F1 (blocks operational acceptance on staging):** the staging `permissions` catalogue holds 37 keys and has NO `b2b:view`, `b2b:message`, `b2b:manage` and none of `network:post`, `profile:edit`, `profile:submit`. Production holds 41 (`b2b:*` and `network:post` present, from `B2B_PROD_PERMISSION_RECONCILIATION.sql` and RBAC-FIX-02). Migrations never insert catalogue rows, so on staging no business role can hold the B2B permissions: the B2B workspace, and profile/post authoring, answer 403 for every role. The catalogue repair is a governed SQL run (review script, fresh Neon snapshot, read-only dry run, Owner instruction); it was not run here.
- **B2B-EXT-12-F2 (information):** the code of #1000-#1003 (thread `sender: own|peer`, tests) is on main but not deployed. The staging Worker still serves the previous version, which returns `senderBusinessId` in the thread read. This is closed behind `B2B_INQUIRIES_ENABLED`, which is off on staging, so no tenant can reach it; deploying is a governed `deploy-staging` run.
- **B2B-EXT-12-F3 (information):** no verified business and no active B2B terms version exist on staging or production, so no enrolled paid business exists to accept against; enrolment needs an Owner-activated terms version.

## 4. Ordered gates for the Owner (each its own instruction; none executed)
1. Neon snapshot of staging, then the read-only dry run and the governed execution of the B2B permission reconciliation on staging (script `B2B_PROD_PERMISSION_RECONCILIATION.sql`, RBAC-FIX-02 for the three network keys). Resolves F1.
2. `deploy-staging` of main (code of #1000-#1003). Resolves F2. Controls stay off.
3. Owner activation of `B2B_CATALOGUE_ENABLED` and `B2B_INQUIRIES_ENABLED` on STAGING ONLY, an activated terms version and two verified synthetic businesses, then operational acceptance: the five integration journeys and the populated browser run (`playwright.b2b-populated.config.ts`) repointed at staging, plus a security pass (authorization matrix, tenant isolation, leakage, rate limits). Not authorized by "B2B-EXT-12" alone because it activates a restricted feature.
4. Production stays untouched until the Owner's final release signature.

## 5. Executed on Owner instruction (2026-12-20, staging only)
Owner instruction: snapshot staging, dry-run and run the permission reconciliation; deploy staging; activate the two controls on staging only; leave production untouched.
- **Snapshot:** `snap-still-dawn-auc21df3` (`pre-b2b-ext-12-permission-reconciliation-2026-12-20`) of the staging default branch `br-bold-water-aukjlvw3`. Branch `br-shy-queen-aueufksu` untouched.
- **Dry run** (real statements, assertions, forced rollback): B2B keys +3 permissions / +36 grants (12 eligible Owner, Admin and Manager system roles); network keys +1 permission (`network:post`; `profile:edit` and `profile:submit` already existed) / +8 grants (8 Owner and Admin roles).
- **Executed** as two transactions through the Neon SQL tool with the same statements and assertions as `B2B_PROD_PERMISSION_RECONCILIATION.sql` and `RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql`: permissions 37 to 41 (equal to production), grants 401 to 445. All assertions passed (no platform-only key, only the approved system roles, no unrelated change). **F1 resolved.**
- **Controls:** `B2B_CATALOGUE_ENABLED` and `B2B_INQUIRIES_ENABLED` = "true" in the API `[env.staging.vars]` table only, pinned by `b2b-ext-12-staging-activation-scope.test.ts`. They take effect only when this change is merged (Owner) and `deploy-staging` is approved by the Owner at the GitHub environment gate. Not merged, not deployed at the time of writing.
- **Still pending, in this order:** Owner merge, `deploy-staging` run (expected commit = the merge commit), activation of a B2B terms version and two verified synthetic businesses on staging, operational acceptance and the security pass, recorded here.
- Production: untouched (read-only checks only).
