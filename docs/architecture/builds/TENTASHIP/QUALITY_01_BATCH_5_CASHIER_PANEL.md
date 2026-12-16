# QUALITY-01 batch 5: cashier PWA report panel

Status: implemented and tested locally, including real-browser acceptance. Not CI verified, merged, deployed or activated.

## Owner decision
The Owner approved adding ONE route to the locked cashier allow-list: `POST /staff-quality-reports` (submit only). The allow-list is otherwise unchanged (now eleven routes).

## What changed
- **API:** `cashier-scope.ts` allows exactly `POST /staff-quality-reports`. History (`GET`), reopen, the platform workspace and the customer routes remain refused with `CASHIER_ROUTE_DENIED`. Authentication, the feature gate (generic 404 while `QUALITY_REPORTS_ENABLED` is off) and the rate limit are unchanged; the reporter is tagged `cashier` from the verified token, never from the request.
- **Web:** a "Report an issue" card on the cashier **Account** screen only (`CashierReportIssue`), rendered only while `QUALITY_REPORTS_ENABLED` is on. It is an inline card, not a floating panel, and is never on Serve or Redeem, so it cannot interrupt a transaction. The floating panel stays excluded on every `/cashier` route.
- **Action:** `cashierSubmitQualityReportAction` runs under the cashier credential, fixes the route to `/cashier/account` (never read from the form), refuses the confidential category (also not offered), takes the locale from the request, and calls only the one approved route.
- **Wording:** reuses the existing localized `common.reportIssue.*` strings; no new keys.

## Not in this batch
Report history and reopen for cashiers (kept off the cashier surface), screenshot upload, anonymous reports.

## Verification (local)
- API unit: cashier scope tests updated and passing (exact eleven-route list; a test asserts only the submission is allowed); full suite result recorded in the completion report.
- API integration (`quality-cashier.integration.test.ts`, real PostgreSQL, real guard and authentication): cashier token submits and is recorded as `cashier`; refused on history, reopen and the platform workspace; generic 404 while the control is off with nothing written; a revoked cashier session gets 401.
- Web: action test 6/6, component test 2/2, conformance test (cashier code calls only allowed routes) passing; tsc and eslint clean.
- Browser acceptance (`e2e/components/cashier-report.spec.ts`, real Chromium, the REAL card with its real CSS module and each language's real `common` catalogue, stubbed submit): **120/120** across 16 languages (LTR and RTL), desktop and Pixel 7. Checks: inline card (no dialog), submit disabled until a category is chosen, the confidential category is not offered (9 categories), no text-identifier or route field, only category, description and device leave the form, success announced, no horizontal overflow, no leaked message keys, keyboard order and submit, axe WCAG 2.2 AA in Day and Night for en, fr, ar, ur, zh-Hans and de.
- Not run: human screen-reader pass; WebKit and Firefox; the full Account page (only the card is fixtured).

## Owner open items
Activation of `QUALITY_REPORTS_ENABLED` per environment; whether cashiers should also see their own report history.
