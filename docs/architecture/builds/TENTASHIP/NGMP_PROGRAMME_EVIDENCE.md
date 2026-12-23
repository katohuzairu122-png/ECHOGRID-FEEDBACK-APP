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

## NGMP-03 platform announcements to businesses — backend implemented and tested locally
- Design: an announcement is an operational notice (plain text, no media, no Community post), separate from MEDIA-01 posts. Publishing pins the audience rules and writes one recipient row per matching active business in the same transaction (`INSERT ... SELECT`, unique per announcement and business, so delivery is idempotent); a later segment edit never changes who was told. Withdrawal is a status change, so businesses stop seeing it at once; history is kept.
- Authority: drafting and audience preview need a platform administrator. Publishing and withdrawing need `network:publish_direct`, re-resolved from the database under row locks in the publishing transaction (verified owner or Owner-delegated publisher), and the route stays closed while `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` is not exactly "true". No new control was added; the administrator, support, billing and moderation roles never confer publication.
- Privacy: the platform sees only recipient and read counts, never which business user read it. Audience preview is suppressed below 5. Businesses read only their own delivery (tenant id from the verified session); impersonated, cashier and branch-scoped sessions are refused.
- Schema: `platform_announcements`, `platform_announcement_recipients`, migration `0197_platform_announcements.sql` (additive; applied only to a local disposable PostgreSQL 16 database; not applied to any shared database). Both tables classified in the runtime-role manifest (no DELETE).
- Routes: `/platform/announcements` (list, draft, edit draft, audience, publish, withdraw) and `/business-announcements` (list, mark read).
- Tests (local): 8 route authorization-matrix tests (401, 403 for support, billing and no role on all six routes, publish closed for every non-"true" control value, 400 before data access) and 5 PostgreSQL integration tests (non-owner administrator cannot publish and nothing is delivered; owner publishes to exactly the matching businesses with rules pinned; per-business read state and isolation; no double publish, no edit after publish, withdrawal removes it; a customer segment cannot be targeted). Route sweep, API type check (including test config) and lint pass.
- Not built: the PCC communications screen and business inbox UI (and their locale strings), customer-facing distribution beyond the existing MEDIA-01 official posts, e-mail or push fan-out, scheduled publishing. Customers receive official content only through the existing MEDIA-01 path, untouched.

## NGMP-04 business communication: own-segment targeting — backend implemented and tested locally
- Finding: the existing Message Centre and campaign engine already provide enrolled-member targeting (`all_members`), RFM targeting, consent, suppression, frequency cap, plan entitlement and volume gates re-checked at delivery, one delivery row per customer and a synthetic provider. Nothing there was duplicated or changed.
- Built: business-owned SAVED SEGMENTS (`business_segments`, migration `0198_business_segments.sql`, additive, local disposable database only): named, versioned, allowlisted rules (points balance, visit count, days since last visit, days as a member; AND; at most 8) over the business's own active members. A campaign may now name one with `{kind: 'saved_segment', segmentId}`; the campaign engine and its gate are unchanged, so consent, suppression, frequency and plan checks still decide every delivery. The tenant is always the session's business; a foreign, archived or unknown segment resolves to nobody and cannot be used to create a campaign. Routes under the existing `/communications` router (same COMMUNICATIONS_ENABLED control, same permissions): list, preview count, create, edit, archive. The new table is classified in the runtime-role manifest (no DELETE).
- Tests (local): 4 unit tests (allowlist, bound parameters and tenant, fail-closed unknown field, audience shape), 5 route tests (404 for every non-"true" control value, 401 without a token), 4 PostgreSQL integration tests (rule semantics and exclusions, tenant isolation, versioning/duplicate/archived, end-to-end campaign reaching only consented segment members). Existing communications (45), communications-runtime and RFM integration tests, runtime-role security, route sweep, type check and lint pass.
- NOT built and BLOCKED on Owner decisions: an in-app campaign channel in the Message Centre. It needs (1) a gated plan feature and an approved plan entitlement for in-app marketing (approved-plans is Owner-approved), (2) a customer consent scope for in-app marketing and its consent screen, (3) a decision whether a one-to-many in-app message is marketing (consent required) or a service notice (as the one-to-one thread is, per `contact-policy`). The existing delivery gate already lists `in_app` as a channel; only campaigns, policy, suppression and plan data exclude it.
- Not built: business segments screen and its locale strings.
