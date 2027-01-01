# TSL-UX-B2B-R01A: Business Network navigation foundation

Status words are strict. Implemented and tested locally; not CI verified, merged, deployed, activated or accepted. Staging only; production unchanged.

## Purpose and scope
Replace the single documentation-style Business Network landing page with an independent-route workspace: Discover is the entry, every destination has its own route, and navigation is two connected levels (global workspaces, then the Business Network destinations). R01A is the foundation; R01B to R01H carry the feature depth (see `FOLLOW_UP_SCHEDULE.md`).

## Architecture
- `apps/web/src/lib/network-navigation.ts`: pure registry (id, href, owned routes, permission). Presentation only; every route keeps its own server-side checks.
- `app/dashboard/network/layout.tsx`: persistent workspace layout (permission filtered panel, no API reads).
- `components/network/network-context-nav.tsx`: desktop contextual panel (1024 px and up), route-derived active state, local collapse, no prefetch.
- `components/workspace/feature-menu.tsx`: `hierarchical` opt-in adds the global level ("All workspaces") to the existing header drawer; other menus unchanged.
- `app/dashboard/network/network-workspace.tsx`: the former landing page split by view; each route reads only what it shows. Routes `page.tsx` are thin wrappers. `catalogue/discover/discovery-view.tsx` is the shared commercial search used by the legacy route and Materials & Procurement.
- Server actions redirect to the route that owns the form (settings, collaboration, partnerships, notifications); `revalidatePath('/dashboard/network', 'layout')` refreshes every route.
- A business not yet enrolled sees the existing participation message with a link to Network Settings on Inquiries and Materials & Procurement instead of a 404.

## Security
No permission, role, tenant, feature-flag, rate-limit or audit logic changed. The registry and panel never grant access. Unauthorised callers still receive the existing `notFound()` per route. No migration. No dependency on Tentaship Digital Commerce. Consent: the existing acceptance action is unchanged; the permanent banner on normal pages is replaced by a compact prompt while participation is not active (full flow R01C).

## Measurements (local disposable stack, synthetic owner; NOT staging)
Full load of `/dashboard/network`, three runs each, same script:

| | API requests | TTFB | DOMContentLoaded | network idle |
|---|---|---|---|---|
| Before (main 1a602daf) | 27 / 27 / 27 | 568 / 531 / 459 ms | 745 / 635 / 699 ms | 1536 / 1382 / 1353 ms |
| After (R01A) | 19 / 19 / 19 | 366 / 326 / 346 ms | 514 / 439 / 465 ms | 1333 / 1249 / 1265 ms |

Client navigation between routes (API requests per route, panel click): procurement 1, inquiries 3, partnerships 7, collaboration 5, notifications 6, overview 5, settings 4. Opening, closing, collapsing and the global level cost 0 browser requests and 0 API requests. Authenticated staging latency is not measured (no approved account).

## Verification
Web: `tsc --noEmit`, `eslint . --quiet`, vitest (all suites) pass. Real browser (W4, `w4-acceptance/tsl-b2b-r01a.spec.ts`): Discover entry, eight-link panel, active state, client navigation without a document load, back/forward, deep link, collapse, mobile two-level drawer, Escape, no overflow at 320/375/768/1440/1920 in light and dark, Arabic RTL at 375/1440. Screenshots are real captures (run artifacts, not committed).

## Open items
Linguistic review of the new strings (ar, es, fr published; twelve drafts unreviewed). Partnership detail pages (`/dashboard/network/<id>`) highlight Partnerships in the desktop panel but not in the drawer. Owner visual acceptance before R01B.
