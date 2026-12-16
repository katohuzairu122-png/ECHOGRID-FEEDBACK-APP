# QUALITY-01 batch 1: "Report an issue" panel, classification, minimal context, submissions

Status: implemented; tested locally; not CI verified; not merged; not deployed; not activated (control `QUALITY_REPORTS_ENABLED` is off and absent from every committed Worker config).

## Scope of this batch
In: the panel (web), the closed 10-category classification, the closed minimal-context contract, authenticated submission routes, duplicate detection, a per-reporter daily cap, the confidential redirect for security reports, localization in 16 locales, migration 0179.
Out (later batches, not started): PCC "Quality & Feedback" workspace, lifecycle transitions and history, user report history and notifications (batch 2); translation-governance integration (I18N-GOV-02D/E), screenshot upload, confidential security path wiring, anonymous public-site reports, cashier PWA panel, retention job, localization acceptance (batch 3).

## Architecture
- Contract: `packages/shared-types/src/quality-report.ts` (categories, statuses, context schema, route normalisation, text cleaning, limits). One source for web and API.
- Control: `QUALITY_REPORTS_ENABLED`, exact `"true"` only, generic 404 before authentication, registered in `config-registry.ts` (Owner approval list) and `env.ts`. The web panel has its own matching variable of the same name; both must be "true".
- API: `POST /api/v1/customer-quality-reports` (customer session) and `POST /api/v1/staff-quality-reports` (staff-plane session: business staff, cashier token, platform staff). Reporter and role come from the verified session. Impersonated sessions are refused. No read, list or update route exists in this batch.
- Data: `quality_reports` (migration `0179_quality_reports.sql`). All ten lifecycle statuses are declared; a new row is always `SUBMITTED`. Columns hold only: reporter (one of customer or user), role, category, description, normalised route, locale, optional app version, optional catalogue revision, optional translation key, device category, dedupe hash, created and expiry timestamps.
- Web: `components/quality/report-issue-panel.tsx` (non-modal, controlled fields, remount after each action, live region outside the remounted form, Escape closes and returns focus), mounted from `ReportIssueMount` in the root layout only when the control is on and someone is signed in. Not shown on sign-in, recovery, cashier or kiosk routes.

## Safeguards (each enforced in code and tested)
| Risk | Control |
|---|---|
| Private data in context | `.strict()` schema; unknown keys (token, email, user id, cookie, amount) rejected; route reduced to a template (no query, hash, identifiers); the panel states what is sent |
| Role spoofing | role is derived by the server; a body `role` is rejected |
| Vulnerability text in the general queue | category refused by the route (422 `USE_CONFIDENTIAL_PATH`) and by a database CHECK; the panel shows a link to the existing confidential form (`/support`) and sends nothing |
| Queue inflation / spam | one open report per reporter and identical content (partial unique index, repeat returns the existing report); 20 reports per reporter per 24 hours; global and per-customer rate limiters |
| Markup or control characters | control and bidi-override characters stripped; stored and rendered as plain text only |
| Retention / deletion | `expires_at` set at creation (730 days, engineering default); rows erased with the account by foreign-key cascade; registered in the customer data inventory |
| Runtime privileges | manifest class RUNTIME, INSERT and SELECT only |

## Evidence (local)
- API integration (real PostgreSQL, migrated with the real `drizzle-kit migrate` to 0179): `quality-reports.integration.test.ts` 10/10.
- Runtime-role security 16/16; customer-data inventory 2/2; E-2 mutating-route sweep 1/1 (the staff route is listed with its reason); unit sweeps 276/276.
- Web: panel 7/7 (component tests), contract 6/6, i18n and localization-drafts 368/368. `tsc` clean in api, web and tests; eslint clean on new files.
- NOT RUN: real-browser, RTL, Day/Night and screen-reader acceptance of the panel (batch 3); hosted CI (pending push).

## Owner decisions requested
1. Confirm the 10 categories (SPELLING_ERROR and OTHER are the Owner's; the other eight are an engineering proposal).
2. Retention period (730 days) and the daily cap (20), both engineering defaults.
3. Where anonymous reports on the public site are wanted and under which abuse controls (needs a separate design).
4. Whether the cashier PWA should ever carry the panel (it is excluded to protect transactions).
5. Activation of `QUALITY_REPORTS_ENABLED` (API and web) after the 0179 migration is applied by environment.

## Known gaps
- `appVersion` and `catalogueRevision` are accepted by the contract but not yet filled by the panel (no runtime source is wired; batch 3 binds them to the exact catalogue revision with I18N-GOV-02).
- The 12 machine-drafted locales are unreviewed; no human linguistic review is claimed.
- Panel strings live under `common.reportIssue` (28 keys) in all 16 locales.
