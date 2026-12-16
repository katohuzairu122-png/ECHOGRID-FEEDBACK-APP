# QUALITY-01 batch 6: anonymous reports

Status: implemented and tested locally (including real-browser acceptance). Not CI verified, merged, deployed or activated. Migration 0182 applied to local disposable databases only.

## Owner decisions (this session)
- Abuse control: network rate limit only (no bot-challenge service, no new dependency or cost).
- Where: public pages only (an allow-list); never sign-in, sign-up, recovery, cashier or kiosk screens.
- Follow-up: none. No account, no email, no cookie, no tracking; the reporter gets a thank-you only and staff cannot reply.

## What changed
- **Schema (migration 0182, depends on 0181 from the I18N-GOV-02 re-land):** `reporter_role` accepts `anonymous`; `quality_reports_one_reporter` now allows zero reporter ids exactly when the role is `anonymous`; a partial unique index makes an identical OPEN anonymous report unique across all visitors. No new table, no runtime-role change.
- **API:** `POST /api/v1/public-quality-reports` (submit only; no read, list or reopen). Order: feature gate (generic 404 while `QUALITY_REPORTS_ENABLED` is off), per-source rate limit (`anonymous-report` bucket plus the kind's global floor), closed body (`qualityAnonymousReportInputSchema`: description 5 to 500 characters, no identity fields), confidential category refused, **global hourly circuit breaker of 60 anonymous reports** (counted from the table; there is no identity to cap by), idempotent insert. The response is only `{ duplicate }`: it never returns an id or another report. The cashier allow-list does not include the route, so a cashier token is refused.
- **Web:** signed-out visitors get the same non-modal panel on the public-page allow-list (`/`, `/legal`, `/terms`, `/privacy`, `/refunds`, `/cookies`, `/support`, `/b/...`). The action decides "anonymous" only from the absence of both sessions on the server (never from a form field), re-checks the allow-list, and uses the 500-character contract. The panel states that no reply is possible and asks the visitor to leave personal details out, hides the history link, and carries an invisible honeypot (unreachable by keyboard); a filled honeypot gets a quiet success and nothing is stored or sent.
- **Platform workspace:** the reporter role `anonymous` is labelled "Anonymous visitor"; no reporter is identified anywhere, as before.
- **Localization:** 2 keys (`common.reportIssue.anonymousNote`, `platform.console.quality.roles.anonymous`) in 16 languages (batch `b8x`); the 12 drafted languages stay unreviewed machine drafts. Registry revision hashes recomputed.

## What is stored
Category, description, page route, language, device category, app and catalogue versions, role `anonymous`, timestamps. No address, cookie, user agent, contact detail or any identifier of the sender. The per-source rate limit uses the network address transiently inside Cloudflare's limiter and stores nothing.

## Limits and risks (stated plainly)
- With no identity, a determined spammer can still fill the queue up to the hourly circuit breaker (60 per hour); staff can bulk-close. A bot challenge would be stronger but was declined (new dependency).
- The circuit breaker is global: a flood from one source can make genuine anonymous reports fail for up to an hour. This trades availability of anonymous reports for protection of the staff queue; signed-in reports are unaffected.
- Free text may still contain personal data despite the warning; it is retained 730 days like every report (manual migrator-run purge, batch 4).
- Legal answers R10 (L-1 to L-6) remain open; no legal approval is claimed.

## Verification (local)
- API integration (`quality-anonymous.integration.test.ts`, real PostgreSQL, real route and guard): no identity columns or ids stored; duplicate answered; confidential, over-long, extra identity fields and forged role refused; generic 404 while off; 429 from the rate limiter; cashier token refused; hourly breaker stops at the cap. Existing quality, e2 sweep and truncate-guard integration suites pass with the migration.
- Web: action 6 anonymous tests, route allow-list test, panel tests; tsc and eslint clean in web, api and shared-types.
- Browser (`quality-anonymous.spec.ts`, real Chromium, the real panel in anonymous mode): **120/120** across 16 languages (LTR and RTL), desktop and Pixel 7: note shown, 500 limit, no history link, honeypot invisible and not keyboard-reachable, only typed values submitted, appears on public pages only, axe WCAG 2.2 AA Day and Night for en, fr, ar, ur, zh-Hans and de. The existing quality panel spec was re-run alongside (116 tests) and passes.
- Not run: human screen-reader pass; WebKit and Firefox; load or abuse testing against a deployed Worker.

## Owner open items
Activation of `QUALITY_REPORTS_ENABLED` per environment (the control now also exposes the anonymous route); whether 60 per hour is the right breaker; migration 0182 authorization by environment (after 0181).
