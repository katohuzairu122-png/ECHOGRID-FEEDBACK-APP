# TENTASHIP-RELINK-PERF-01 — production evidence and authenticated benchmark contract

**Date:** 2026-12-26. **Scope:** Tentaship / Echo Grid repo ONLY. **Classification:** READ-ONLY PUBLIC ROUTE CHECKS COMPLETE; AUTHENTICATED PERFORMANCE ACCEPTANCE NOT RUN. No deploy, migration, release activation, or configuration change authorized.

## Verified sources

- PERF-01: [PR #1053](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/1053), merged 2026-12-26 06:33 UTC, 41/41 check runs successful. Source: `apps/web/src/app/loyalty/dashboard/qr/qr-home-counters-stream.tsx` and `deferred-recent-activity.tsx`. Primary QR credential no longer waits for loyalty wallet counters; secondary activity lazy-mounts near viewport.
- PERF-03: [PR #1056](https://github.com/katohuzairu122-png/ECHOGRID-FEEDBACK-APP/pull/1056), merged 2026-12-26 14:57 UTC, 40/40 check runs successful. Source: `apps/web/src/app/dashboard/loyalty/page.tsx`. Independent formatting, translations and first-page account request execute concurrently; management authorization gate remains first.
- Cloudflare production Worker deployments as read 2026-12-26: `echo-grid-feedback-api` version `0ba1fc56-4e30-4975-b8e1-08264b84a57a` (2026-12-26 11:56 UTC), `echo-grid-feedback-web` version `97276fa1-e446-42ad-93f9-8859212f198b` (12:03 UTC), `echo-grid-feedback-cashier` version `116dccc0-0d3c-4485-b9a2-50e7219c70af` (2026-12-15 11:19 UTC). All observed deployments routed 100% traffic. These version IDs did not reveal source commit provenance.
- Cloudflare staging API and web Worker deployments are older (2026-12-25). Stage-vs-production parity is not established.

## Actual public browser probe (Cloudflare Browser Rendering, 390 x 844, anonymous, 2026-12-26)

| Route | Result | Browser service call elapsed (NOT load time) |
|---|---|---|
| `https://echo-grid.uk/` | Tentaship landing page, H1 `One account. Every loyalty.` | 4820 ms |
| `https://echo-grid.uk/login` | H1 `Choose how to sign in` | 2142 ms |
| `https://echo-grid.uk/loyalty/dashboard/qr` | Anonymous sign-in page (not QR credential) | 2131 ms |
| `https://echo-grid.uk/dashboard/loyalty` | Anonymous sign-in selection (not loyalty dashboard) | 2075 ms |

The elapsed numbers include Cloudflare remote browser startup and API execution. **Never report them as FCP, LCP, TTI, TTFB, RUM, or route-transition time.** No authenticated browser/session was available through the connected browser tool.

## Next required acceptance: exact authenticated journeys on a DISPOSABLE synthetic environment

Reuse existing test infrastructure instead of building a new auth bypass:
- `apps/web/playwright.ux-acceptance.config.ts` explicitly restricts DB to `echogrid_ux_test` on localhost.
- `apps/web/ux-acceptance/team-roles.spec.ts` creates synthetic owners/managers/staff through real signup/invitation and exercises business navigation. It already calls `gotoSettled` and `measureSettled`.
- `apps/web/ux-acceptance/platform-roles.spec.ts` exercises platform roles and denied access. Stable `data-testid=platform-access-denied` should remain enforced.
- `apps/web/w4-acceptance/community.spec.ts` runs customer Community journeys on disposable W4 PostgreSQL. Keep distinct customer JWT and role boundaries.
- `apps/web/ux-acceptance/measure.ts` measures accessibility/navigation geometry, **not latency**. Add an explicitly named timing sampler rather than repurposing these metrics.

### Matrix and measurements

| Persona | Journey | Assert | Measure |
|---|---|---|---|
| Customer | Sign in → QR → Community → My posts → QR | QR first usable before wallet counters, no access to merchant links | navigation/route readiness and request count, p50/p95 |
| Owner | Dashboard → Loyalty → Surveys → Dashboard | permitted link visibility, correct business ID and data isolation | transition latency, API waterfall and p50/p95 |
| Manager | Dashboard → Loyalty → Community → Dashboard | business-scoped navigation only, no owner-only actions | latency and request count |
| Cashier | Serve Customers → permitted menu → Serve Customers | no Tiers/Rewards management; no unauthorized links | route readiness/latency and network waterfall |
| Platform staff | Console → permitted tab; forbidden role → denied screen | no bypass of platform permissions | readiness/latency and permission denial |

- Viewports: **320, 390, 1280 px**, at least Chrome desktop and mobile emulation. Include **Arabic RTL** for navigation surfaces and basic keyboard/back navigation.
- Record **cold navigation** separately from **client-side link transitions** and **warm reload**, 5 repetitions per route and persona minimum for exploratory measurements. Measure `performance.getEntriesByType('navigation')` only for document navigation; use a monotonic timestamp around client transitions until a stable route-specific readiness locator appears. `networkidle` is not a universal proxy for readiness due to polling.
- For each sample: route, persona, viewport, environment, commit/build/version, phase, duration_ms, API request count, errors, and timestamp. Do not log cookies, account identifiers, tokens, draft contents or personal details.
- Acceptance criteria: permissions must pass without exception; no raw translation keys, broken transitions, blocking error pages or horizontal overflow. **Establish a measured latency baseline before choosing numerical performance thresholds**; don't fabricate SLA targets.
- Do not use production customer accounts or seed production data; for staging Access, use an explicitly approved synthetic identity/session.
- Run and review PR CI and browser traces; if a regression is found, open a separate, narrowly scoped code PR with cause, before/after evidence and rollback considerations.

## Release provenance and owner gate

The production API/web have updated deployments, but a version timestamp is not proof of an exact Git SHA. Correlate deployment run artifacts/provenance with Cloudflare deployment IDs before claiming PERF-01/03 are present on production. The repo's protected production release workflow requires exact `main` SHA, approved GitHub Environment and typed confirmation. No release is authorized by this audit.

**Next decision:** approve execution of synthetic authenticated relinking benchmark in an isolated local/staging test environment. Any production deployment remains separately owner-controlled.

## PERF-04 development continuation — executable authenticated evidence (same branch)

**Code added, hosted acceptance not yet confirmed:**
- `apps/web/ux-acceptance/relink-perf.ts` captures route-level wall-clock time from immediately before navigation to the existing ready-locator check, plus aggregate HTTP/API failures and redirect destination. It explicitly does not claim to measure Web Vitals, true usability, or production performance.
- Existing `team-roles.spec.ts` now records owner, manager and staff samples; existing `platform-roles.spec.ts` records admin, support and billing samples. Original real authentication, permission checks, synthetic identities and local-database restrictions are preserved.
- `relink-perf-summary.mjs` writes `relink-perf-04-summary.json` (p50/p95, sample count, readiness count, errors) from `relink-perf-04.ndjson`. `.github/workflows/ux-acceptance-browser.yml` runs it even after a failed test and uploads the redacted, route-level artifact.
- Samples use existing navigation repetitions. **Their sample counts are exploratory, not a five-run benchmark or SLA certification.** The summarizer reports n explicitly. Browser jobs must pass before treating results as accepted.
- Customer and dedicated cashier journeys remain out of scope of this first instrumented pass; the earlier matrix remains the target. Any complete five-persona/3-width/RTL production readiness claim remains **PENDING**.
- No product runtime source, production feature flag, migration or deployment changed.

## PERF-05 targeted retest — 2026-12-27

Owner-authorized development continuation after #1065 merged. Hosted UX job 161052740731 (run 52085768963) had 241 exploratory samples, 239 header-ready. Admin customer list at 1280 px had one not-ready probe (API stack logged 429 RATE_LIMITED at PlatformCustomersPage); staff team settings at 390 px had one not-ready probe (staff must redirect to /dashboard/loyalty/scan, not receive management access; the shared local rate limiter also activated during staff journeys). The earlier header-only metric does not prove page-content readiness or diagnose every server-side failure. No production regression is established.

Targeted retest code adds five document navigations at each affected viewport, after a 61-second pause to let the existing shared test-address limit drain; the real rate limiter, permission checks and existing exploratory samples are retained. Administrator must see the customer search control on the exact customer list route. Staff must see the Serve Customers content on the exact permitted route and must not have the Team link. No extra privileges, server-rate-limit changes or retries of failed readiness checks. The targeted-document phase is separate in the redacted artifact; unexpected destinations are redacted rather than logging possible identifiers. Failing probes are retained and fail their acceptance assertion. These are five targeted samples per affected route, not a broad five-sample/cross-browser benchmark. Hosted acceptance pending; no runtime or production configuration changed. Customer and dedicated cashier benchmarks, full 320px/RTL matrix and version provenance remain open.
