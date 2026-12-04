# PR #758 release preparation (A8, A11, profile tabs, sign-in fixes)

Status: PREPARED, NOT EXECUTED. Nothing here has been deployed or migrated. Every step below needs the Owner's explicit instruction.

## 1. Contents
| Block | Change | Needs migration? |
|---|---|---|
| A8 | Platform messaging policy: 30 new conversations per staff member per hour, admin-configurable at `/platform/messaging-policy` | Yes: `0133_platform_messaging_policy` |
| A11 API | Public directory returns only profiles that opted in (BDPN approved and published) | No |
| A11-WEB-1 | Business "Public listing" page (draft, send for review, withdraw, list again) | No |
| A11-WEB-2 | Public profile page `/b/<handle>`; landing cards link to it | No |
| UI | Footer wordmark, logo outline, customer profile tabs, sign-in chooser (no double prompt) | No |

Feature flags: `TENTASHIP_BADGES_ENABLED`, `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED` stay off; `NETWORK_FEED_ENABLED` is untouched.

## 2. Migration 0133 (additive)
- Creates one new table `platform_messaging_policy` (singleton row, CHECK-bounded). No existing table, column or data is altered or dropped. No backfill.
- The code tolerates the table being absent (`MessagingPolicyRepository.get` returns the default of 30), so **API deploy and migration may happen in either order**; the policy console can only save after the table exists.
- Runtime role: `platform_messaging_policy` is classified RUNTIME (INSERT/SELECT/UPDATE, no DELETE) in `runtime-role-manifest.json`; regenerate and apply `provision-runtime-role.sql` only where the runtime role is managed by that script, and run `verify-runtime-role.sql` afterwards.
- Rollback: `DROP TABLE platform_messaging_policy;` is safe before any policy is saved (the code then falls back to the default). After a save, export the row first.

### Order of operations (each step Owner-authorized)
1. Staging: Neon snapshot/branch of the staging database, then Actions -> *Migrate staging database* (`migrate-staging.yml`) on the reviewed `main` SHA.
2. Verify on staging: `SELECT count(*) FROM __drizzle_migrations;` equals `node apps/api/scripts/lib/migration-journal.mjs count`; `\d platform_messaging_policy`; `verify-runtime-role.sql` passes.
3. Staging deploy (`deploy-staging.yml`) and smoke test (section 4).
4. Production: Neon snapshot, then *Migrate production database* (`migrate-production.yml`: `expected_commit` = full SHA of `main`, `confirmation` = `MIGRATE_PRODUCTION`, `production` environment approval).
5. Production deploy (`deploy-production.yml`: `expected_commit`, `DEPLOY_PRODUCTION_RELEASE`; two environment approvals: API then web). See `docs/PRODUCTION-RELEASE.md`.

## 3. Preconditions
- The Owner merges PR #758 (the assistant never merges); CI green on the merge commit.
- Production `production` environment reviewers and branch protection confirmed (see `PRODUCTION-RELEASE.md`).
- Production/staging migration ledgers read-only reconciled against the journal immediately before step 1 (stale evidence is not accepted).

## 4. Smoke test after deployment (synthetic data only)
1. `GET /api/v1/public/businesses` returns 200 and only opted-in businesses (empty is valid).
2. A test business Owner opens Dashboard -> Profile -> Public listing, saves a draft, sends it for review; a different platform admin approves; the listing appears in the directory and at `/b/<handle>`; the Join button leads to `/loyalty/join`.
3. Withdraw the listing: `/b/<handle>` returns 404 and the card disappears.
4. Platform console `/platform/messaging-policy` loads (admin only), shows 30, saves a change (only after migration 0133), and the change is enforced on the next new conversation.
5. Customer sign-in: customer-only account lands in the customer area; business-only in the dashboard; dual identity sees one chooser; choosing the business entry does not ask twice.
6. Customer My profile: each section opens as its own tab.
7. Footer wordmark readable; logo outline visible on the customer screen.

## 5. Rollback
- Web/API: redeploy the previous `main` SHA via the same workflows (idempotent). The A11 pages degrade to 404/empty, never to private data.
- Database: see section 2.

## 6. Still blocked on Owner decisions (not in this release)
Manager default grants for `profile:edit`/`profile:submit` (conflicts with D-02); source of truth for verification status; media storage for logo and cover image; schema for hours, social links, published contact and published programmes; real support URLs for A12 channels; original mockups for fidelity comparison; I18N-02; LP-07. es/fr/ar copy added in this PR is machine-translated and has had no native review.
