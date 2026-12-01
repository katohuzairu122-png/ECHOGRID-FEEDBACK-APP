# CX-25/26/28/29: unified sign-in and account recognition (2026-12-01)

Status: IMPLEMENTED and locally verified (unit/component tests, typecheck, lint). Not exercised end to end against a live API in this session; hosted CI and real-device acceptance still to run. CX-27, CX-30 and CX-32 (account linking, switcher, migration) are NOT built; see the end.

## Architecture findings
Customer credentials (`customer_credentials`, API `/customer-auth/email/login`) and business credentials (`users`, API `/auth/login`) are separate stores, even for the same email. They issue separate HttpOnly sessions (customer rotating cookies, staff `ff_access_token`/`ff_refresh_token`). Neither service has account lockout counters (only per-source and per-identifier rate limiters), so trying both on one submission cannot lock an account; it spends one attempt in each limiter. Logout already returns to `/` for business (`logoutAction`) and customer (`customerLogoutAction`); the cashier host is separate and refused by `refuseOnCashierHost`.

## What changed
- `/login` keeps the accepted branded layout but is now the one public sign-in with neutral wording (four languages). Submitting calls `unifiedSignInAction`, which asks each domain's EXISTING endpoint independently with the same email and password and sets only the cookies of a domain whose own credential verified.
- Failure is always the same generic message whichever accounts exist; rate limiting or unavailability is shown only when nobody authenticated. Both attempts run together so timing does not reveal which answered.
- Routing is decided on the server (`postSignInRoute`): customer only opens Community; business only opens the dashboard; both verified opens `/account/choose`. A return path is honoured only for the workspace that actually authenticated (`/loyalty/...` for customers, `/dashboard...` for business); everything else, including external or malformed paths, falls back to the home of that workspace.
- `/account/choose` re-verifies both sessions with the API, fails closed (opens the single verified workspace, or sign-in), and its buttons are plain navigation: no session or privilege is created, merged or transferred.
- PWA (CX-16): `sw.js` is served `no-cache`, registered with `updateViaCache: 'none'`, and an installed app checks for a new version whenever it returns to the foreground; cache name bumped to v2 (old shells deleted on activate); offline pages follow the device dark preference. The worker still caches only the offline page and handles only navigations (asserted by tests).

## Not done (needs a decision or a migration)
- CX-27 secure account linking, CX-30 account switcher with step-up, CX-32 identity association schema. A safe design needs a verified-association table (migration) and a step-up prompt for the other credential; it is not built here and no migration was prepared. Matching email or phone alone never links accounts in this implementation.
- Multi-business selection after business sign-in is handled by the existing dashboard business context; not changed.
- The role-specific entry `/loyalty/login` (OTP and email for customers) is unchanged and remains available for contextual enrolment.

## Visual consistency (CX-11/15/19)
`AuthSplitLayout` (`components/auth/auth-split-layout.tsx`) is the one public authentication frame, extracted from the accepted business login: brand panel, language selector, form card, support and legal links. `/login`, the customer email sign-in and the customer phone-code sign-in all render inside it. Evidence in `evidence/auth-*.png` (before: the customer phone screen used a separate plain layout).
Legacy "Echo Grid" labels still present in the shared brand panel and logo (recorded for BRAND-01; not changed). Forgot-password, registration and recovery pages still use their own layouts and are the next candidates for the same frame.
