# ADMIN-UX-01 — Unified Administration Workspace and Interface Compaction

Status: Batch 1 (01A/B/C and the density plumbing of 01I/J) implemented and tested locally. Batches 2–4 follow in this document.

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

## i18n
11 new keys (8 categories, `platform.nav.overview`, `platform.nav.reports`, `platform.console.adminWorkspacesTitle`) in en/ar/es/fr and AI-drafted for the 12 other locales (`batches/admin-ux-01.json`; AI_TRANSLATED, no human review claimed).

## Verification (Batch 1)
Component and unit tests, eslint and tsc pass locally. Browser measurements and screenshots are recorded in Batch 4.
