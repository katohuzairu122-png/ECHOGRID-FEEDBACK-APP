# B2B production visibility — diagnosis (read-only, 2026-12-05)

Deployed: production API and web Workers deployed from `main` 93d599e (run 47480130445, smoke blocks 2E–2H passed). The B2B code is present: `dashboard-nav.tsx` lists `/dashboard/network` and shows it only with `b2b:view` (presentation only; the API enforces each route with `requirePermission`). Migrations: ledger 137 (B2B tables present).

## Confirmed root cause
The production `permissions` catalog (35 rows) contains **no `b2b:*` row**. The permission seed (`db:seed`) was never run against production and migrations do not insert catalog rows, so no role can hold `b2b:view`: the Business Network entry is hidden (desktop and mobile Menu use the same list) and every `/b2b/*` route answers 403. The same gap exists for `network:post`, `profile:edit` and `profile:submit` (also absent from the catalog; outside this repair, owner decision below). `b2b:moderate` is code-owned and platform-only (`platform/b2b-permissions.ts`), intentionally not a business permission.

## Production state (non-sensitive)
| Item | State |
|---|---|
| Businesses | 3 active (ids 1dfd3dc6, 372db054, e4fe02f8), 0 custom roles |
| System roles per business | Owner 34, Admin 32, Manager 25, Staff 3 permissions; Cashier (1 business) 3 |
| b2b grants | 0 on every role |
| B2B participation | 0 participations, 0 partnerships, 0 requests |
| B2B terms | **0 terms versions, 0 receipts**: enrollment is fail-closed (`B2B_TERMS_NOT_ACTIVE`) |
| Business verification | **0 `business_verifications` rows**: B2B activity requires a verified business (`B2B_VERIFICATION_REQUIRED`) |
| The Network page | handles missing terms as an expected pre-activation state (no crash) |

So repairing permissions makes the section visible and reachable; actual participation additionally needs owner-approved terms published and a verified business. Neither is bypassed or auto-accepted.

## Repair (separately reviewable)
`B2B_PROD_PERMISSION_RECONCILIATION.sql`: inserts the 3 catalog rows and grants them to live SYSTEM Owner, Admin and Manager roles of ACTIVE businesses only. Effect on production: **3 permission rows + 27 grants** (3 businesses × 3 roles × 3 permissions). Staff, Cashier, custom and deleted roles are never touched; it asserts so inside one transaction and is idempotent.

Rehearsal (local throwaway PG16 migrated to 0136, fixture with 4 businesses incl. an inactive one, Staff/Cashier, a custom role and a deleted system role): run 1 = 3 permissions + 27 grants; run 2 = 0 + 0; inactive business, Staff, Cashier, custom and deleted roles held 0 b2b permissions.

## Functional acceptance
Authorization is by role permission: Owner/Admin/business-wide Manager receive `b2b:view|manage|message`; Cashier and Staff never do; customers have no business role. Authenticated browser acceptance with test identities on production was NOT performed (it needs the repair applied first).

## Owner decisions
1. Authorize running the script (after a Neon snapshot) on production.
2. Also reconcile `network:post`, `profile:edit`, `profile:submit` (same cause, affects the Community hub and business profile pages)? Separate reviewed script.
3. Publish owner-approved B2B terms and verify businesses (platform operations) before participation can start.
