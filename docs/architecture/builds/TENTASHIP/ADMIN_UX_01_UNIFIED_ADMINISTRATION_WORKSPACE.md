# ADMIN-UX-01 — Unified Administration Workspace and Interface Compaction

Status: all four batches implemented; verified locally in Chromium (see Verification). Awaiting Owner acceptance. Not merged, not deployed.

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

## 01G Remaining workspaces, 01I density, 01J navigation
Business network, billing, publishing and communications, legal and governance and platform operations keep their pages and routes unchanged (no feature, route or permission was removed, so no compatibility redirect is needed; the registry test proves every route is still listed once). They gain, through the shared shell and layout only: the compact sticky toolbar, scoped density (h1 20–24 px, h2 16 px, card padding 8–12 px, page padding 12–16 px), the contextual `CategoryTabs` row of sibling workspaces, the bottom navigation (Overview, Businesses, Customers, Reports, More; entries a role may not open are filtered out) and the compact legal footer. Per-page row-level compaction of legacy pages beyond the shared density rules (for example the customer list, which still has small row controls) is recorded as follow-up, not claimed.

## i18n
38 new keys (Batch 1: 8 categories, `platform.nav.overview`, `platform.nav.reports`, `platform.console.adminWorkspacesTitle`; Batch 2: 27 under `platform.console.ws`) in en/ar/es/fr and AI-drafted for the 12 other locales (`batches/admin-ux-01.json`; AI_TRANSLATED, no human review claimed).

## Verification
Local, disposable PCC fixture, Chromium (`apps/web/e2e/admin-ux-01.spec.ts`, `playwright.admin-ux.config.ts`, same disposable-database guards as the PCC config):
- Existing PCC browser spec (`platform-console.spec.ts`): 5 of 5 pass, including the axe WCAG AA scan in Day and Night, keyboard/skip link, every language, RTL, and 320–1920 px overflow.
- Measurement run: 72 page loads (6 workspaces x 6 widths 320/360/390/768/1024/1440 x light and dark): horizontal overflow 0 on every one.
- Toolbar height 53 px at every width (target 48–56; the previous context bar had a minimum of 80 px). h1 20 px up to 1023 px, 20.5 at 1024, 24 at 1440. One h1 per page.
- Dashboard first screen: toolbar, metric grid and the first category rows at 390x800; full dashboard height 1359 px at 390, 986 px at 1440.
- Unit/component: workspace registry mapping, dashboard, toolbar-dependent layout, category tabs, business and customer tabs, report filter, compact legal footer links; eslint and tsc clean.
Not measured or not done: before screenshots (the previous interface was not captured; its CSS minimums are the baseline), Firefox/WebKit for the new spec (CI runs those for the PCC spec), a screen-reader pass with real assistive technology, real production data (the fixture has no businesses). Known open: some legacy pages (the customer list) still have rows with controls under 44 px.
