# Staging authenticated acceptance, runtime role findings and camera preparation (2026-12-03)

STAGING ONLY. Production was not accessed. No secret, password or token is recorded here. Deployed build under test: main 1db2283 (API `b2276dbc`, web `5e753676`, cashier `65b66908`). Repairs below are NOT deployed.

## 1. Synthetic test data register
All identities use the `delivered+stgtest-*@resend.dev` sink (Resend's own test recipient; no external person receives mail). Passwords live only in the session scratchpad.
| Role | Identifier | Business | Status |
|---|---|---|---|
| Owner A | delivered+stgtest-owner-a@resend.dev | `d2b39cc7-b1ff-467f-ab32-ee31d619e4f6` "STG TEST Business A (synthetic)" | registered, verified, business created |
| Owner B | delivered+stgtest-owner-b@resend.dev | `754a86e6-b940-4a9e-a556-1aa0c8ad3570` "STG TEST Business B (synthetic)" | registered, verified, business created |
| Branch A1 | `21caf7d1-7320-44e1-9312-33aa3910f79e` | A | created |
| Branch B1 | `40191b9f-c176-4c02-b85e-0380af3e325f` | B | created |
| Cashier A | username `stgcashiera`, id `a06a5bb2-19d5-48ff-840b-388fcf69370f` | A / Branch A1 | created, logs in |
| Cashier B | username `stgcashierb`, id `62c5af56-8bec-4b0a-a929-c430b8c24632` | B / Branch B1 | created |
Not yet created: customers (3), managers (2), second cashiers, kiosk terminals (kiosk is disabled on staging, section 4). Transactions, memberships and rewards: none yet. No pre-existing record was modified. Nothing was deleted.

## 2. Results (actual HTTP/browser operations against staging)
| Check | Result | Evidence |
|---|---|---|
| Business registration with terms | PASS | browser, `/signup?role=business`; page shows "Check ... for a verification link" |
| Verification email delivered | PASS | Resend shows the message to the sink; contains a single-use link, 60-minute expiry stated |
| Verification link opened in a browser | **FAIL, STG-REPAIR-01** | `GET /verify-email?token=...` returns 307 to `/login` (signed-out visitor); the verify button is never reached |
| Verification via the same API the form calls | PASS | `POST /auth/email-verification/confirm` 204 |
| Verification link reuse | PASS | second confirm 400 `INVALID_RESET_TOKEN` ("invalid or has expired") |
| Login after verification | PASS | `/auth/login` 200; browser reaches `/dashboard` |
| Business creation (browser) | PASS | redirected to the programme setup page; business row present |
| Business onboarding landing | PASS | programme setup page lists the programme choices; "no programme active" shown |
| Branch creation (both businesses) | PASS | 201 |
| Cashier creation with administrator re-authentication | PASS | 201 for both; business code assigned |
| Cashier sign-in (managed login) | PASS | 200 with the right business code |
| Cashier credentials on another business's code | PASS (refused) | 401 `INVALID_CREDENTIALS` |
| Cashier wrong password | PASS (refused) | 401 `INVALID_CREDENTIALS` |
| Cashier token on owner-only routes (`/branches /team /cashier-accounts /billing/subscription /businesses`) | PASS (refused) | 403 `CASHIER_ROUTE_DENIED` |
| Cashier A token with business B header | PASS (refused) | 403 `CASHIER_ROUTE_DENIED` |
| Business isolation: owner B on business A (`/branches /team /cashier-accounts /loyalty/programs`) and owner A on B | PASS (refused) | 403 `NOT_A_MEMBER` |
| Request without a token | PASS (refused) | 401 |
| Kiosk list and check-in | LIMITATION | 404 `NOT_FOUND`; `KIOSK_ENABLED` is off on staging. Not activated. |
| Password recovery, resend verification, link expiry timing | NOT EXECUTED | |
| Customer registration, login, discovery, enrollment, consent, QR, accrual, redemption, history, community, profile, logout | BLOCKED | Staging customer email auth answers 503 `Service unavailable` on `POST /customer-auth/email/register/request` (email-auth composition not configured/enabled; activation is an Owner decision). The only other customer path is phone OTP, which needs a real SMS delivery and a code that cannot be read from a synthetic address. No customer was created. A single OTP request to the Twilio magic test number +15005550006 returned 204 (no real delivery). Unblock: Owner decision to configure `CUSTOMER_EMAIL_AUTH_ENABLED` on staging, or provide a test phone. |
| Programme configuration, rewards, manager invitation, analytics, Network participation | NOT EXECUTED | |
| Cashier customer lookup, purchase recording, duplicate protection, session expiry | NOT EXECUTED | needs a customer and an active programme |
| Session revocation, consent withdrawal, branch isolation (two cashiers on one business) | NOT EXECUTED | |
Observation: the verification email still says "Echo Grid" (BRAND-01 is reserved and not touched).

## 3. Confirmed defects
| ID | Defect | Status |
|---|---|---|
| STG-REPAIR-01 | Business verification link unreachable signed out: `/verify-email` was not a public path | fixed in PR #744 (draft), regression test fails without the fix |
| STG-REPAIR-02 | Sign-in form panel stays white in Night mode (labels, inputs, links) | fixed in PR #745 (draft) for `/login` and customer sign-in; `/signup`, `/forgot-password`, `/reset-password` still open |
| STG-FIX-01 | Flaky kiosk test (test synchronization) | PR #742 (draft) |

## 4. Runtime database security (OD-22, STG-OBS-02)
Actual runtime identity (read from Cloudflare Hyperdrive configs, no secret read): the staging Worker reaches Neon through Hyperdrive config `echo-grid-feedback-staging` with origin user **`neondb_owner`**, host `ep-sparkling-hall-au6p04ch-pooler`. The production Hyperdrive config `echo-grid-feedback-db` also uses `neondb_owner`. So both applications run as the schema owner, which can alter and drop tables and disable triggers. The role listing alone would not prove this; the connection config does.

The repository already contains the design: `apps/api/scripts/runtime-role/` (manifest of 216 tables and 10 sequences, `provision-runtime-role.sql`, `verify-runtime-role.sql`, generator). It has not been run on any shared database. Local proof on a disposable PostgreSQL 16 database with the full journal (0000 to 0132, 216 tables):
- Provisioning ran clean; the verification script returned zero violations.
- Runtime login can read 198 tables, insert into 188, update 105, delete from 10, truncate none.
- Denied as designed: CREATE TABLE and CREATE FUNCTION (schema), ALTER and DROP TABLE (owner only), TRUNCATE, DELETE and UPDATE on `audit_log`, disable triggers, CREATE ROLE, reading `stripe_read_*` tables. A GRANT attempt grants nothing.
- The 18 tables with no runtime privilege are intentional in the manifest (privacy, retention, signed-evidence, stripe-read, partner-credit authorization tables). Some are referenced by code (`stripe_read_*`, `settlement_custody_authorization_links`, `privacy_requests`, `legal_holds`); those paths are served by separate restricted routes and must be confirmed against the app before any cutover.
Not proven: that the full application works under the restricted role (needs the API integration suite run with the runtime login and a staging trial).

Staging-only cutover plan (NOT executed, needs your approval):
1. Create the application login on the staging branch (password generated and stored only in a secret store). Apply `provision-runtime-role.sql`, then `verify-runtime-role.sql`; expect zero rows.
2. Create a second Hyperdrive config for the runtime login; keep the owner config for migrations only (the migration workflow already uses its own connection string).
3. Point the staging Worker binding at the new config; run the smoke steps and the authenticated acceptance suite; keep the old config for instant rollback.
4. Rotation: reset the login password in Neon, update the Hyperdrive origin, redeploy nothing (Hyperdrive reads the origin). Recovery: re-point the binding to the owner config.
5. Only after a clean staging week consider production, under a separate approval.

## 5. Camera acceptance preparation (OD-24)
Staging URLs: cashier `https://echo-grid-feedback-cashier-staging.katohuzairu122.workers.dev/cashier/login`; web `https://echo-grid-feedback-web-staging.katohuzairu122.workers.dev`; customer QR page after customer sign-in.
Accounts: cashier A (`stgcashiera`, Business A, Branch A1) and cashier B; credentials are held by the engineer and are shared out of band, not in this repository.
Kiosk: **not testable**, `KIOSK_ENABLED` is off on staging; enabling needs your approval and a pepper secret.
Device requirements: a phone with a rear camera (Android Chrome and iPhone Safari), HTTPS only, camera permission granted to the site, screen brightness at least 60%, a second device to show the customer QR.
Fixtures: customer QR codes from the three staging test customers once created (not yet created).
Ten scenarios (record device, OS, browser, lighting, distance, result, screenshot or video):
1. Valid customer QR, good light, cashier phone.
2. Valid QR on a dimmed customer screen.
3. Valid QR printed on paper.
4. QR at a steep angle.
5. QR at 40 cm and at 10 cm.
6. Expired or revoked customer QR (expect refusal).
7. A QR from another business's customer (expect refusal, no data from the other business).
8. Non-Tentaship QR (expect a clear error, no crash).
9. Camera permission denied, then granted (expect recovery path).
10. Same QR scanned twice quickly (expect no duplicate transaction).
Expected: a scan identifies the customer only. It never records a purchase; a purchase needs the cashier to enter and confirm it. Do not record simulated browser scans as camera acceptance.
