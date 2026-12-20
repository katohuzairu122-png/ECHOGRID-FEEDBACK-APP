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
