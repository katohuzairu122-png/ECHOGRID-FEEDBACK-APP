# NGMP-02 to NGMP-10 — implementation evidence (running record)

Branch `claude/ngmp-01-10` (PR 1020). Status words are strict. Lab measurements are lab only; no field Core Web Vitals are claimed.

## NGMP-02 platform segments — backend implemented and tested locally
- Contract: `packages/shared-types/src/platform-segments.ts` (allowlisted typed rules per population, counts suppressed below 5).
- Schema and migration: `apps/api/src/db/schema/platform-segments.ts`, `apps/api/drizzle/0196_platform_segments.sql` (additive; applied only to a local disposable PostgreSQL 16 database; not applied to any shared database).
- Service and routes: `apps/api/src/platform/segments/` mounted at `/platform/segments` (platform administrators only, role re-resolved from the database per request). Counts only: no member list, identifier or export exists. Business RFM segmentation is untouched.
- Tests: unit (rule allowlist, parameter binding, suppression), route authorization matrix (401 without a token; 403 for support, billing and no platform role on all six routes), integration against local PostgreSQL (count accuracy, AND semantics, versioning, audience immutability, archive).
- Not done: the PCC workspace screen and its 16-locale strings; business-owned saved dynamic rules. Both remain open.

## NGMP-06 — Kiosk customer views (closed)

Status: implemented, tested (local); CI pending on PR 1024. Not deployed, not activated (`KIOSK_ENABLED` unchanged).

- Verified earlier (unchanged): terminal registration/revocation, `Authorization: Kiosk` credential confined to `POST /kiosk/checkin`, flag `KIOSK_ENABLED`, replay and duplicate protection, visit-only check-in.
- Business-wide read (preserved): `GET /kiosk-terminals/checkins` (flag, `loyalty:accounts:view`, business-wide access).
- Branch-scoped serving read model (new, uses the existing `loyalty:serve` permission; no business-wide permission granted to cashiers):
  - `GET /loyalty/kiosk-checkins`: last 15 minutes, one row per customer, display name, tier, points, affordable-reward count; no customer id, phone or full name. Branch = the signed cashier/branch context when present.
  - `POST /loyalty/actions/resolve-kiosk-checkin {checkinId}`: re-verifies the check-in (business, branch scope, recency, active customer/membership/account), then answers in the exact shape of a phone lookup (signed lookup token bound to the staff user + business-scoped card). Nothing is written. Preview, purchase and redemption keep their own server-side validation; no new ledger or redemption path exists.
  - Both routes are on the cashier allow-list as exact entries (13 routes now), 404 while the flag is off, rate-limited like lookup.
- Web: "Recent kiosk check-ins" panel inside the existing Serve Customers workspace (`StaffQrMenu`, shared by the dashboard Serve screen and the Cashier app). Read through `/api/loyalty/kiosk-checkins` (staff) and `/cashier/api/kiosk-checkins` (cashier session, scope from the signed session only). Visibility-aware polling (10 s; 30 s back-off after a failure), request cancellation, loading / empty / error states, every 401/403/404 clears the list and hides the panel, keyed by branch so a branch change discards the list. Selecting a row submits `operation=kiosk-checkin` to the same serve action, which opens the existing lookup workflow. Kiosk management page remains owner/manager only.
- Strings: `loyalty.staff.serve.kioskCheckins.*` and `errors.checkinUnavailable` in en, es, fr, ar and the 12 draft locales (machine-drafted, still unreviewed); revision pins in `locale-registry.ts` recomputed.
- Tests: API integration 6 (content, no ledger effect, recency/branch/one-per-customer, tenant isolation, immediate disappearance, no contact data, handoff scope); route/boundary unit tests (flag off 404, unauthenticated or kiosk-credential 401); exact allow-list guards updated (13 routes, one new cashier utility). Web: panel 9 tests (data, empty, error, 404/401/403 clearing, polling, hidden-tab pause, cancellation on unmount, disabled while pending, Arabic RTL).
- Not verified here: browser-level mobile/desktop rendering (component tests only); a live cashier end to end on staging (needs staging deployment and Owner instruction).
