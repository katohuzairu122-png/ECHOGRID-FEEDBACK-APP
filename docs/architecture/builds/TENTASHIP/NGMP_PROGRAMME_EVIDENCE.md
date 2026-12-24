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

## NGMP-07 — Module routing and code splitting (lab measurement)

Status: implemented, tested (local unit + typecheck + production build). CI pending. Field metrics (INP, LCP) NOT measured.

Finding: the module routes were already independent (one Next.js route per workspace, 215 routes). The cost was a shared first-load shell: a ~112 KB validation-library chunk (zod) travelled with the shared shell of ~120 routes because three zod-free helpers lived in modules that also build zod schemas, and client components imported them from the package barrel.

Change (no behaviour change; the original modules re-export everything, so every existing import keeps working):
- `packages/shared-types/src/i18n-core.ts` (new, zod-free): `textDirection`, `isRtlLocale`, `DEFAULT_LOCALE`, `DEFAULT_TIMEZONE`, `LOCALE_LABELS`, `resolveSupportedLocale` (same outcome as parsing with `localeSchema`), `type Locale`. `i18n.ts` keeps the schemas and re-exports the core.
- `packages/shared-types/src/guidance-constants.ts` (new, zod-free): `GUIDANCE_TUTORIAL_ID`; `guidance.ts` re-exports it.
- Client imports switched to the deep zod-free paths: `language-selector`, `preview-language-selector`, `cashier-language-offer`, `i18n/runtime-locales`, `lib/guidance/sync`.

Measured with `next build` (`.next/diagnostics/route-bundle-stats.json`, uncompressed first-load JS per route, 215 routes):

| Stage | Median | Min | Max |
|---|---|---|---|
| Programme start (before NGMP-01 work) | 872,772 | 824,651 | 928,893 |
| After the earlier quality/translation split | 805,795 | 758,098 | 861,731 |
| Start of NGMP-07 (current main + NGMP-06) | 807,577 | 758,523 | 863,666 |
| After the locale split | 806,047 | 646,358 | 863,471 |
| After the guidance split | 695,069 | 646,358 | 859,663 |

Net: median −13.9% in this block, −20.4% since the programme start. The zod chunk is now in the first load of 10 routes (was about 120); those use it from client forms. No route was removed, merged or lazy-loaded on a guess; further splitting of those forms is listed as future work. Lab bytes are not user-perceived performance and no INP/LCP claim is made.

## NGMP-08 — Authentication and authorization reconciliation

Status: implemented, tested (local). CI pending.

`apps/api/src/ngmp-authority-reconciliation.test.ts` drives the REAL composed app (every feature control open) over every registered route under the platform segments, platform announcements, business announcements, communications, automation and kiosk-terminal prefixes (more than 30 routes, discovered from the live route table, so a new route is covered automatically):
- anonymous and malformed-bearer requests: 401 on every route and method;
- a cashier-scoped token: 403 `CASHIER_ROUTE_DENIED` on every route (none is on the cashier allow-list);
- a kiosk terminal credential: 401 on all of them.
Reconciled with the existing guards: the mutating-route sweep (anonymous/malformed), the exact cashier allow-list (13 routes, including the two NGMP-06 serving routes), the kiosk boundary test, and the official-publishing authority tests (publish and withdraw need `network:publish_direct` resolved from the database under a row lock, behind `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED`). No authority was widened; administrator, moderation and support roles still never confer publishing.
## NGMP-04 business communication: own-segment targeting — backend implemented and tested locally
- Finding: the existing Message Centre and campaign engine already provide enrolled-member targeting (`all_members`), RFM targeting, consent, suppression, frequency cap, plan entitlement and volume gates re-checked at delivery, one delivery row per customer and a synthetic provider. Nothing there was duplicated or changed.
- Built: business-owned SAVED SEGMENTS (`business_segments`, migration `0198_business_segments.sql`, additive, local disposable database only): named, versioned, allowlisted rules (points balance, visit count, days since last visit, days as a member; AND; at most 8) over the business's own active members. A campaign may now name one with `{kind: 'saved_segment', segmentId}`; the campaign engine and its gate are unchanged, so consent, suppression, frequency and plan checks still decide every delivery. The tenant is always the session's business; a foreign, archived or unknown segment resolves to nobody and cannot be used to create a campaign. Routes under the existing `/communications` router (same COMMUNICATIONS_ENABLED control, same permissions): list, preview count, create, edit, archive. The new table is classified in the runtime-role manifest (no DELETE).
- Tests (local): 4 unit tests (allowlist, bound parameters and tenant, fail-closed unknown field, audience shape), 5 route tests (404 for every non-"true" control value, 401 without a token), 4 PostgreSQL integration tests (rule semantics and exclusions, tenant isolation, versioning/duplicate/archived, end-to-end campaign reaching only consented segment members). Existing communications (45), communications-runtime and RFM integration tests, runtime-role security, route sweep, type check and lint pass.
- NOT built and BLOCKED on Owner decisions: an in-app campaign channel in the Message Centre. It needs (1) a gated plan feature and an approved plan entitlement for in-app marketing (approved-plans is Owner-approved), (2) a customer consent scope for in-app marketing and its consent screen, (3) a decision whether a one-to-many in-app message is marketing (consent required) or a service notice (as the one-to-one thread is, per `contact-policy`). The existing delivery gate already lists `in_app` as a channel; only campaigns, policy, suppression and plan data exclude it.
- Not built: business segments screen and its locale strings.

## NGMP-05 automation — verified and guarded; platform-scope workflows NOT built (blocked on Owner decisions)
- Finding: the existing engine already provides what the directive asks of a governed workflow: workflow definitions as data (no code, no outbound step), enable, pause, archive and cancel-run controls, run history and step logs, a synthetic dry-run preview that performs nothing, a deterministic idempotency key per workflow version, customer and source event, loop detection, per-customer run limits, bounded retries, and delivery that still passes the consent, frequency and plan gate. Existing tests pass locally (8 unit files, 59 tests; 3 PostgreSQL integration files, 25 tests).
- Added: `automation-boundaries.test.ts` (4 architectural guards). They fail if the action allowlist gains a publish, post, announcement, webhook or platform action (checked by adding one: the guard failed), if any platform trigger can be defined, if any automation file imports the network (official publishing), community, platform, drops, shuffle or sponsors modules, or if a persisted automation operation loses its business id parameter. This makes "no publishing bypass" a tested property instead of a convention.
- Why platform-scope workflows are not built: the engine's persistence, runner and events are keyed by business and customer, and every action changes one business's own customers. A platform workflow would act on other tenants' data or on official publishing, which is an Owner decision, not an extension. Decisions needed before any build: (1) which platform events may trigger (for example business registered, verification submitted), (2) which actions are allowed (the only candidate consistent with MEDIA-01 is creating an announcement DRAFT that a person with official authority publishes), (3) whether platform workflows get separate tables and a separate PCC department entry (recommended: yes, same pure core, separate persistence, so a bug in one scope cannot reach the other), (4) approvals and a kill switch.
- Not built: business-workflow conditions on saved segments (the engine's conditions read facts supplied by the event producer; a saved-segment condition needs membership computed at ingest in every producer), automation screens.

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

## NGMP-10 — Consolidated acceptance and programme closure

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted. Nothing below is deployed, activated or accepted.

| Block | Delivered | Merged | Not delivered (reason) |
|---|---|---|---|
| NGMP-01 | Inventory and gap register | PR 1020 | none |
| NGMP-02 | Platform segments backend (migration 0196) | PR 1020 | PCC screen (needs 12-locale strings and an Owner placement decision) |
| NGMP-03 | Platform announcements backend (migration 0197), business inbox API | PR 1021 | PCC and business inbox screens (same reason) |
| NGMP-04 | Business saved segments, `saved_segment` campaign audience (migration 0198) | PR 1022 | in-app channel (three Owner decisions recorded) |
| NGMP-05 | Automation boundary guards over the existing engine | PR 1023 | platform-scope workflows (four Owner decisions recorded) |
| NGMP-06 | Business-wide read, branch-scoped serving read model, hand-off into the existing lookup workflow, Serve Customers panel (dashboard and Cashier app), 12 locales | PR 1024 (CI pending) | browser-level mobile/desktop checks |
| NGMP-07 | zod-free locale and guidance helpers; median first-load JS −13.9% (−20.4% since programme start), lab | PR 1025 (CI pending) | further splitting of the 10 routes that still load zod from client forms |
| NGMP-08 | Authority reconciliation test over every NGMP route | PR 1025 | none |
| NGMP-09 | Kiosk window-read index (migration 0199), 8.1 to 2.8 ms at 100k rows locally | merged with PR 1023 via PR 1026 | INP, LCP, API latency under load (no field or load-test environment used) |

Verification evidence this block (local): API full unit suite 443 files / 6,110 tests pass; web full unit suite 404 files / 3,335 tests pass; NGMP-06 integration 6 pass and the kiosk integration 9 pass on a disposable local PG16; tsc and eslint clean on touched packages; `next build` passes. Guards updated deliberately (each listed in its PR): cashier allow-list (13 routes), cashier route tree (one utility), reviewed loyalty GET list (`/kiosk-checkins`).

Acceptance list from the NGMP-06 directive, mapped to evidence: feature flag disabled (boundary test: generic 404 on `/kiosk-terminals/checkins`; the two serving routes 404 after authentication when `KIOSK_ENABLED` is off, panel hides on 404); unauthorized and unauthenticated (boundary and reconciliation tests); cross-tenant and cross-branch (integration: tenant isolation, branch filter, hand-off scope); cashier assigned-branch (branch from the signed session, route ignores any branch parameter); owner and manager (business-wide read kept behind `loyalty:accounts:view`, kiosk management page unchanged); expired check-ins and inactive memberships (integration); duplicate check-ins, replay and device revocation (existing kiosk integration tests, unchanged); mobile and desktop responsiveness (component test for wrapping and RTL only; no browser run); existing workflow integration (the check-in opens the phone-lookup state, so preview/purchase/redemption validation is the existing one); no unauthorized balance or ledger mutation (integration: balance and transaction count unchanged; neither route writes).

Open Owner gates (nothing was done about them): apply migrations 0195 to 0199 to a shared database; production or staging deployment; `KIOSK_ENABLED` and communications activation; the in-app channel decisions; platform-scope automation decisions; PCC screens for segments and announcements; production go-live of Report-an-issue.
## NGMP-05 automation — verified and guarded; platform-scope workflows NOT built (blocked on Owner decisions)
- Finding: the existing engine already provides what the directive asks of a governed workflow: workflow definitions as data (no code, no outbound step), enable, pause, archive and cancel-run controls, run history and step logs, a synthetic dry-run preview that performs nothing, a deterministic idempotency key per workflow version, customer and source event, loop detection, per-customer run limits, bounded retries, and delivery that still passes the consent, frequency and plan gate. Existing tests pass locally (8 unit files, 59 tests; 3 PostgreSQL integration files, 25 tests).
- Added: `automation-boundaries.test.ts` (4 architectural guards). They fail if the action allowlist gains a publish, post, announcement, webhook or platform action (checked by adding one: the guard failed), if any platform trigger can be defined, if any automation file imports the network (official publishing), community, platform, drops, shuffle or sponsors modules, or if a persisted automation operation loses its business id parameter. This makes "no publishing bypass" a tested property instead of a convention.
- Why platform-scope workflows are not built: the engine's persistence, runner and events are keyed by business and customer, and every action changes one business's own customers. A platform workflow would act on other tenants' data or on official publishing, which is an Owner decision, not an extension. Decisions needed before any build: (1) which platform events may trigger (for example business registered, verification submitted), (2) which actions are allowed (the only candidate consistent with MEDIA-01 is creating an announcement DRAFT that a person with official authority publishes), (3) whether platform workflows get separate tables and a separate PCC department entry (recommended: yes, same pure core, separate persistence, so a bug in one scope cannot reach the other), (4) approvals and a kill switch.
- Not built: business-workflow conditions on saved segments (the engine's conditions read facts supplied by the event producer; a saved-segment condition needs membership computed at ingest in every producer), automation screens.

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
## NGMP-09 — Measured optimization (kiosk check-in read)

Status: implemented, tested (local). Migration 0204 is additive and NOT applied to any shared database (Owner gate).

Measured on a disposable local PG16 (100,000 check-ins for one business, 30 in the 15-minute window), `EXPLAIN (ANALYZE, BUFFERS)` of the "Recent kiosk check-ins" window query:
- Before: sequential scan of the append-only `kiosk_checkins` table, 99,992 rows filtered out, 1,725 buffers, execution 8.1 ms.
- After `kiosk_checkins_business_created_idx (business_id, created_at)`: index range scan, execution 2.8 ms; cost now follows the matching rows, not the table size.
The table only grows, and every open counter polls it (10 s, visibility-aware), so the unindexed scan would have grown without bound. Migration `0204_kiosk_checkins_recent_idx` (CREATE INDEX only; the table is small until kiosks are activated). Other NGMP read paths reuse existing indexes (segments by `(business_id, status)` uniques, recipients by primary key). Lab database timing is not a production latency claim; API latency under load, INP and LCP are NOT measured.
Web bundle result: see NGMP-07 (median first-load JS −13.9%).
