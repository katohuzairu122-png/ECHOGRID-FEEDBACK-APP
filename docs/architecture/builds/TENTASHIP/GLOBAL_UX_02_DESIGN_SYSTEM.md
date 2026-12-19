# GLOBAL-UX-02 — Tentaship design system (authoritative standard)

Purpose: one reusable interface foundation, adopted per operational purpose. Scope: presentation only; no business logic, permission, tenant rule, route or data change. Depends on ADMIN-UX-01 (`ADMIN_UX_01_UNIFIED_ADMINISTRATION_WORKSPACE.md`).

## 1. Tokens (GLOBAL-UX-02B)
- Colour, typography, themes: unchanged, owned by `apps/web/src/app/globals.css` (`@theme`, brand/accent/neutral scales) and the workspace Day/Night theme. Logo, palette and typography are protected brand assets.
- Sizing vocabulary: `apps/web/src/components/ds/tokens.css` (`--ds-header-h` 52, `--ds-bottomnav-h` 56, `--ds-page-pad` 14, `--ds-gap` 10, `--ds-card-pad` 10, `--ds-control` 44, `--ds-radius`, `--ds-icon`, `--ds-text-body` 14, `--ds-text-secondary` 12.5, `--ds-h1`, `--ds-h2`, `--ds-focus`, breakpoints 640/1024). Components use `var(--ds-*)`; do not hardcode page-specific sizes.
- Scoped density for existing consoles: `WorkspaceShell density="compact"` (CSS in `workspace.module.css`).

## 2. Components (GLOBAL-UX-02C) — the single implementation of each
| Need | Component |
|---|---|
| Application shell, header, sidebar, bottom navigation | `WorkspaceShell` + `WorkspaceNavigation` (compact toolbar, logo, theme) |
| Responsive toolbar | `PlatformToolbar` pattern (inline controls from 640 px, account menu below); `wrapToolbar` for consoles with many variable controls |
| Responsive tabs / dropdown navigation | `ds/ResponsiveNav` (dropdown below 640 px, tabs from it); used by `WorkspaceTabs` and `CategoryTabs` |
| Searchable selector | `workspace/EntitySelector` |
| Metric panel and item | `ds/MetricPanel` (one shared border, equal heights, links) |
| Data states | `ds/state`: `DataState` (value / loading / unavailable / disabled / unauthorized), `FigureText`, `StateNotice` (empty, disabled, unauthorized, unavailable, loading) |
| Error state | existing `components/error-state.tsx` |
| Cards, buttons, badges, forms, dialogs | existing `components/ui` |
| Compact legal footer | `workspace/CompactLegalFooter` (keeps every legal link) |
| Accordion / drawer | native `<details>` disclosure; no competing implementation exists, add to `ds/` only when first needed |
| Data table, compact list | existing page tables and lists; a shared `ds` table is follow-up and must wrap, not replace, them |

### 2.1 Shared data components (OD-03 batch 2)
`components/ds/data-table.tsx` (table from 640 px, stacked cards below), `compact-list.tsx`, `confirm-dialog.tsx`, `detail-drawer.tsx` (bottom sheet on phones, side panel from 640 px) and `searchable-select.tsx` (ARIA combobox). Copy is supplied by the caller (localized), authorization stays on the server, targets are 44 px, empty states are explicit. Covered by `shared-components.test.tsx`. Page adoption is incremental and recorded in the route register.

## 3. Data-state rules
A confirmed zero is a value. A failed or partial read is `unavailable` (a dash with an accessible name), never zero. `disabled` (feature control off) and `unauthorized` (role may not see it) are distinct and are not shown as figures. Source of the platform zeros investigated in GLOBAL-UX-02A: the summary endpoint returns SQL aggregates (`count(*)`) over the authoritative tables, so a displayed zero is a confirmed zero; a failed summary read yields no figures and the dashboard shows every figure as unavailable.

## 4. Responsive navigation rules (GLOBAL-UX-02D)
Navigation labels never overlap: tab sets collapse to a dropdown below 640 px (CSS-switched, server-rendered links, so deep links, history and refresh work). Desktop keeps the persistent sidebar; below 1024 px the bottom navigation (Overview, Businesses, Customers, Reports, More for administration) and the toolbar logo are used. Toolbars that cannot fit move secondary controls into one menu.

## 5. Governance (GLOBAL-UX-02K)
New UI must reuse the components above and the `--ds-*` tokens; no page-specific design systems, no second navigation architecture, no oversized layouts without a recorded justification; must pass responsive acceptance (no horizontal overflow, no overlapping controls at 320–1920 px, light and dark), keyboard and screen-reader access, and compose by role (the interface shows only what the role may use; server-side checks remain authoritative). Intentional exceptions are recorded in the route adoption register (`GLOBAL_UX_02_ROUTE_ADOPTION_REGISTER.md`).

## 6. Verification record (this change)
Chromium on the disposable PCC fixture, administration only: 120 page loads (6 workspaces x 10 widths 320/360/375/390/412/768/1024/1280/1440/1920 x light and dark): horizontal overflow 0, overlapping controls 0 (fixed or sticky chrome compared within its own layer), toolbar 53 px. Existing PCC browser spec (axe AA, RTL, every language) passed on the preceding commit. eslint, tsc and 1472 web unit/component tests pass.
Not done and not claimed: authenticated browser acceptance of business, manager, cashier and customer views (no fixture exists in this repo for them), before screenshots, 200% text-size and RTL measurement runs of the new spec, hosted CI for this branch, row-level migration of business and customer page bodies, a shared data-table component.

### 6.1 Business and customer console shell (component fixture)
The REAL compact `WorkspaceShell` (wrapping toolbar, logo link, controls) with six shared `MetricCard`s in the grouped `metricGrid` panel, rendered in Chromium with CSS modules and no server (`e2e/components/console-gux-02.spec.ts`, fixture view `?view=console`; synthetic data): 20 loads (10 widths 320-1920 x light and dark) pass: horizontal overflow 0, overlapping toolbar controls 0, metric cells equal height within each row, toolbar controls at least 44 px. The run found one defect, fixed here: the toolbar logo link was 28 px high and is now 44 x 44. Metric cells of the business overview, community and customer dashboards inherit the grouped panel through the shared `.metricGrid`/`.metric` classes (compact density only).
Still not claimed: real authenticated business, manager, cashier and customer routes in a browser, per-page row migration (tables, drawers, dialogs), before screenshots, 200% text and RTL runs of this spec.

### 6.2 Authenticated browser acceptance (OD-02)
Real stack (wrangler dev --local API + Next.js, disposable `echogrid_ux_test` PostgreSQL, identities created through the real sign-up and sign-in forms; no permission bypass): a business owner measured on six real routes at 390 and 1280 px in both themes (the theme is switched through the app's own cookie). Assertions run with `UX_ASSERT=1`: no horizontal overflow, no overlapping controls, no unresolved translation key, header height at most 64 px below 1024 px. Measured in addition (reported, not asserted): header height, metric panel height, shortcuts count, navigation links, first-screen control count. Visual review of the screenshots found and fixed: a 200 px stacked header, a separate Back row, a repeated business-name eyebrow, a clipped sideways-scrolling Loyalty tab row, dark navigation surfaces in Day mode, an invisible wordmark on the light chrome, and over-tall metric cells. Raw keys `landing.marketing.footer.company` and `legal.footer.nav` came from the component fixture loading only the `common` namespace; the fixture now loads the real catalogue values and the spec asserts none are shown.
Platform administrator, support, billing and an unauthorized (no platform role) account are exercised by `ux-acceptance/platform-roles.spec.ts` (synthetic accounts created through the real sign-up form; the platform role is recorded on the disposable `echogrid_ux_test` database only, then the account signs in through the real form): four console routes x light/dark x 360/390/1280, no overflow, overlaps, raw keys or text Back links; navigation is role-filtered (support has no staff directory; billing has neither staff nor customers). Observed and recorded, not changed: a role opening a registry-hidden route directly receives the route's error view rather than the access-denied view (server-side authorization holds). Roles not yet exercised in the authenticated stack: manager, cashier (needs the dedicated cashier host), customer and restricted customer (need the customer-auth test mailbox).

### 6.3 Contextual navigation (OD-03, permanent requirement)
- The standard header holds only: an icon-only back arrow (hidden on root destinations; 44x44; accessible label; safe parent fallback; never a separate row or a text Back button), the route-derived page/workspace title (`ContextTitle`, longest-prefix match on the permission-filtered navigation registry) and contextual action icons (inbox, verification attention).
- Not allowed in the header: business trading name as title, identity eyebrows, Business Console buttons, standalone language or theme selectors, unrelated navigation buttons, duplicate page titles, logo repetition. Identity data is relocated to the Menu header, not deleted. Business or branch identification stays only where operational clarity or transaction safety needs it (for example redeem, purchases, scan).
- The Menu is the central workspace for secondary destinations and account controls (identity, switching, secondary destinations, Legal Center, Support, language, theme, sign-out). It reuses the same permission-filtered registry and never exposes unauthorized destinations.
- Role-specific bottom navigation is preserved (business: Community, Loyalty, Messages, Menu).
- Adopted: business dashboard, customer workspace, Platform Console, cashier shell. The cashier keeps its transaction-first header (business and branch, kept for transaction safety, plus the branch switcher); language and appearance moved from the header and layout to the Account tab (and the sign-in page). Pending: authenticated manager/cashier/customer/restricted/admin runs.

### 6.4 International and large-text acceptance (OD-03 batch 4)
`ux-acceptance/owner-international.spec.ts` (authenticated owner, real stack): Arabic (RTL, document direction asserted), German, Spanish and French at 320 and 390 px over Overview, Loyalty, Branches and Settings, and 200% root text at 320 and 390 px. Result recorded locally in Chromium: no overflow, overlap, raw key, duplicate or text back control. Finding fixed: at 200% text the Branches summary grid (`grid-cols-2`) overflowed 18 px at 320 px; it now uses a rem-based auto-fit grid. Firefox and WebKit are not installed in this environment; the browser projects run in hosted CI only for the PCC specification.
