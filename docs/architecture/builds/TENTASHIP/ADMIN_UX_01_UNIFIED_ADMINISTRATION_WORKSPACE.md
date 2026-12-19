# ADMIN-UX-01 — Unified Administration Workspace and Interface Compaction

Status: Batches 1–2 (01A–01F and the contextual switching of 01H) implemented and tested locally. Batches 3–4 follow in this document.

## Scope and guardrails
Presentation layer only. No route, API, permission, tenant rule, audit record or release gate is added, removed or widened. Every workspace keeps its own server-side `requirePlatformRole`. The registry (`apps/web/src/lib/platform-console.ts`) stays the single source of workspaces; the logo, palette, typography and light/dark themes are unchanged. Only real backend data is shown (counts via `/platform/command-centre/summary`; an unavailable value is shown as unavailable, never as zero).

## 01A Inventory: feature-to-category mapping
`apps/web/src/lib/platform-admin-workspaces.ts` groups the existing workspaces into the eight categories. A test fails if any registered workspace is missing from, or duplicated across, the categories, so nothing can be lost.

| Category | Workspaces (existing routes) |
|---|---|
| Business Management | /platform/businesses, /platform/business-verifications |
| Customer Management | /platform/customers |
| Moderation and Compliance | /platform/customers/reports, /platform/customers/appeals, /platform/network-moderation, /platform/enforcement, /platform/support |
| Billing and Subscriptions | /platform/billing, /platform/commercial |
| Business Network | /platform/business-network, /platform/tentaship, /platform/loyalty |
| Publishing and Communications | /platform/publishing, /platform/communications |
| Legal and Governance | /platform/legal, /platform/translation |
| Platform Operations | /platform/audit-log, /platform/access, /platform/staff, /platform/operations, /platform/configuration, /platform/quality |

The ten-department pages (`/platform/departments/[department]`) remain reachable; only the dashboard presentation changed.

## 01B Toolbar
`PlatformToolbar` (one sticky ≈52 px row): logo (below 1024 px; the sidebar carries it above), administration identifier, notification badge, pending-verification indicator (admin, not impersonating), language selector with initials and the Business console switch (inline from 640 px, inside the menu below it), account menu (role badge, log out), theme selector (shared shell). The standalone theme row and the oversized buttons are gone.

## 01C Dashboard
Compact 3-column metric grid from the existing summary (each tile links to its workspace) and eight expandable category rows with a `·`-joined subtitle. Categories are computed through `workspacesFor`, so a role sees only what the registry already allows.

## 01I/J (Batch 1 part)
`WorkspaceShell density="compact"` (scoped CSS, other workspaces unaffected except the theme control now 44 px): bottom navigation Overview, Businesses, Customers, Reports, More; compact legal footer keeping every legal link.

## 01D Business workspace
`/platform/businesses/[id]?tab=` with a searchable selector (the first 100 businesses of the existing authorized list) and six deep-linkable tabs: Overview (details, team count), Verification (state for administrators only, read from the existing review endpoint; unavailable is shown as unavailable; link to the full review), Subscription (link to the billing workspace; the API has no per-business subscription read, so none is invented), Network (participation, exit assessment), Actions (status form, impersonation with the same role checks), History (audit log link).

## 01E Customer workspace
`/platform/customers/[id]?tab=` with a selector over masked phones only, and tabs Overview, Intelligence, Reports (open/total counts and, for administrators, the queue link), Restrictions (status, until-dates, warnings), History (hash-chain integrity and moderation history), Actions (sanction and language forms, administrators). No previously restricted personal data is added.

## 01F Moderation
The account report queue gains a report-type filter (GET form, drawn from the rows' reason codes; no reporter identity exists in the row). The duplicate back link is removed (the shell back control remains).

## 01H Contextual switching
`CategoryTabs` (client, `usePathname`) shows the sibling workspaces of the current category as one scrollable row, built by the server layout from the registry for the signed-in role. Tabs, selector and category row are plain links: deep links, history, refresh and bookmarks work.

## i18n
38 new keys (Batch 1: 8 categories, `platform.nav.overview`, `platform.nav.reports`, `platform.console.adminWorkspacesTitle`; Batch 2: 27 under `platform.console.ws`) in en/ar/es/fr and AI-drafted for the 12 other locales (`batches/admin-ux-01.json`; AI_TRANSLATED, no human review claimed).

## Verification (Batch 1)
Component and unit tests, eslint and tsc pass locally. Browser measurements and screenshots are recorded in Batch 4.
