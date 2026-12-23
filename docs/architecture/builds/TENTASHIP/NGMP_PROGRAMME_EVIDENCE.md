# NGMP-02 to NGMP-10 — implementation evidence (running record)

Branch `claude/ngmp-01-10` (PR 1020). Status words are strict. Lab measurements are lab only; no field Core Web Vitals are claimed.

## NGMP-02 platform segments — backend implemented and tested locally
- Contract: `packages/shared-types/src/platform-segments.ts` (allowlisted typed rules per population, counts suppressed below 5).
- Schema and migration: `apps/api/src/db/schema/platform-segments.ts`, `apps/api/drizzle/0196_platform_segments.sql` (additive; applied only to a local disposable PostgreSQL 16 database; not applied to any shared database).
- Service and routes: `apps/api/src/platform/segments/` mounted at `/platform/segments` (platform administrators only, role re-resolved from the database per request). Counts only: no member list, identifier or export exists. Business RFM segmentation is untouched.
- Tests: unit (rule allowlist, parameter binding, suppression), route authorization matrix (401 without a token; 403 for support, billing and no platform role on all six routes), integration against local PostgreSQL (count accuracy, AND semantics, versioning, audience immutability, archive).
- Not done: the PCC workspace screen and its 16-locale strings; business-owned saved dynamic rules. Both remain open.

## NGMP-06 kiosk — verification of the existing implementation
Existing guarantees verified by the existing `kiosk.integration.test.ts` (9 tests, passing locally): credential stored only as a keyed hash and shown once; wrong secret, unknown id and revoked terminal are indistinguishable; check-in is a visit record only (no points, no purchase); replayed nonce and duplicate visit refused; non-member refused with one generic error; revocation immediate and database-enforced; tenant isolation on list/revoke/revoke-all; append-only check-ins. The pure display reducer clears customer data after 30 s. Not built: customer session views of membership and rewards, cashier-assisted redemption from the kiosk (new capability, needs its own design and tests).

## NGMP-09 performance — baseline and first measured change (lab)
Method: `next build` (Turbopack) of the web app, reading `.next/diagnostics/route-bundle-stats.json` (first-load uncompressed JavaScript per route, 215 routes). Same build, same command, before and after.
- Finding: about 94% of every route's first-load JavaScript is one shared set of 15 chunks (about 825 KB); route-specific code adds under 100 KB. A 186 KB shared chunk contained the validation library on every route including the login page.
- Change: `packages/shared-types/package.json` `"sideEffects": false`, so unused schemas are tree-shaken out of client bundles.
- Result (215 routes): minimum 824,651 to 763,297 bytes; median 872,772 to 810,923 (-7.1%); maximum 928,893 to 866,814. Every route improved by 61 KB (e.g. `/login` 838,168 to 776,814; `/dashboard/overview` 876,677 to 814,614). The shared validation chunk fell from 186,043 to 111,912 bytes.
- Verification: web unit tests for `src/lib`, `src/i18n`, `src/components` pass (2,157). Full browser regression runs in CI.
- Second change: client-only constants of the quality report and the translation notice moved to zod-free modules (`quality-report-constants.ts`, `translation-notice.ts`, re-exported from the original modules so no importer changes). Median 872,772 to 805,795 bytes in total (-7.7%); this step alone is about 5 KB. Quality and translation tests: API 408, web components/lib pass.
- Remaining candidates: the remaining 112 KB validation chunk is still imported by client code on every route (other shared-shell importers not yet identified); the 234 KB React runtime chunk is not reducible here. Not measured: INP, LCP, API latency (no representative environment available in this session).

## Status by operation (end of this session)
| Operation | Status |
|---|---|
| NGMP-01 inventory and gap register | implemented (document); runtime route inventory against a live environment not done |
| NGMP-02 platform segments | backend implemented, tested locally; PCC screen and locale strings not built |
| NGMP-03 platform announcements and fan-out | not started (needs the notification sink for customers and businesses, durable outbox and withdrawal handling; MEDIA-01 path left untouched) |
| NGMP-04 Message Centre integration | not started |
| NGMP-05 platform automation scope | not started |
| NGMP-06 kiosk | existing implementation verified (9 integration tests); customer-session and cashier-assisted views not built |
| NGMP-07 module routing | measured only: 94% of first-load JS is one shared shell; no route restructuring made |
| NGMP-08 authority reconciliation | platform segments authority matrix tested (all six routes); other operations pending their own routes |
| NGMP-09 optimisation | two measured bundle changes (median first-load JS -7.7%, lab); no API, query or cache change made; INP and LCP not measured |
| NGMP-10 acceptance | partial: full API unit suite 442 files / 6,101 tests pass, API and web type checks clean, web unit subsets pass; browser, accessibility, RTL and field performance acceptance not run |

## CI finding and fix (NGMP-02)
The PG18 integration job on 2e45cc81 failed one test: `runtime-role-security` requires every new table to be classified in `apps/api/scripts/runtime-role/runtime-role-manifest.json`. `platform_segments` (INSERT, SELECT, UPDATE; archive is a status update) and `platform_segment_versions` (INSERT, SELECT; append-only) were added and the provision/verify SQL regenerated with `generate.mjs` (drift check passes). The test passes locally (16/16) against a disposable PostgreSQL 16 database. Not applied to any shared database; the runtime role is provisioned only by the governed workflow.
