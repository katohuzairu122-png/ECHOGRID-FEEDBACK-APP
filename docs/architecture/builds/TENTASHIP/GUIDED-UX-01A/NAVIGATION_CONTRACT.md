# GUIDED-UX-01A — Navigation and presentation contract (recommended)

Status: RECOMMENDATION for Owner decision (see `OWNER_DECISION_REGISTER.md` D1 to D4). It is written to preserve the Dashboard and the permanent rule GLOBAL-UX-02-OD-03 (`GLOBAL_UX_02_DESIGN_SYSTEM.md` section 6.3). It introduces no second navigation system.

## 1. What exists (V)

- Header (compact density): icon-only Back (`components/workspace/back-button.tsx`), home logo link, route-derived title (`context-title.tsx`), theme toggle unless the theme lives in the Menu (`workspace-shell.tsx`).
- Business bottom navigation: Home (Overview), Loyalty, then Menu; everything else, including Serve customers and Messages, is in the Menu (`app/dashboard/dashboard-nav.tsx`, owner order 2026-12-23).
- Menu: permission-filtered registry rendered on desktop as the sidebar (`styles.sidebar`) and on mobile as a sheet (`workspace-navigation.tsx`).
- Feature sections: tabs (`category-tabs.tsx`, `workspace-tabs.tsx`, `surveys/sections-nav.tsx`).

## 2. Conflict found

The package asks for "Back plus a feature-local hamburger menu". OD-03 forbids unrelated navigation buttons in the header, and the app already has a workspace Menu. A second hamburger that opens a different list would be a competing navigation system.

## 3. Recommended contract

1. **Dashboard stays the gateway.** `/dashboard` keeps onboarding, cashier redirect and the owner/manager Overview unchanged (`app/dashboard/page.tsx`). No Home/Overflow additions.
2. **Back.** The existing icon-only Back is the only Back. Inside a guided dialog, a step Back button moves one step; the dialog Close (X) leaves the dialog; the header Back leaves the page. They never share a control.
3. **Feature-local menu = a contextual action icon that opens the feature's own section list**, built from the same permission-filtered registry. It is placed among "contextual action icons", which OD-03 allows. It lists only the current feature's sub-destinations (for example Surveys: My surveys, Templates, Responses, Distribution, Campaigns, Analytics) and a link to the full Menu. It never lists unauthorized destinations and never duplicates the bottom bar. Where a feature already has tabs, the tabs remain the desktop presentation and the icon is shown only on narrow widths (to avoid two controls for one list).
4. **Mobile.** Bottom navigation is preserved. Feature menu opens as a sheet from the bottom; guided steps open as a full-height sheet below 640 px.
5. **Desktop.** Guided steps open as a centered dialog (max width about 40rem). The Dashboard remains the gateway; the existing sidebar is the Menu and is unchanged. The sidebar in the approved illustration is treated as decorative.
6. **Dialog versus sheet.** One engine component chooses by viewport: sheet below 640 px, dialog from 640 px up. Same content, same step API.
7. **Progress.** "Step N of M" text plus a labelled `progressbar`/`aria-current="step"` list; step titles are translated. No percentage that can drift when optional steps are skipped.
8. **Save and Resume.** Primary button "Save and continue" only after step validation and (where the workflow supports it) a confirmed server save; "Saved as draft" is shown only after the server confirms. Local-only edits are labelled unsaved. Resume lands on the last valid step.
9. **Cancel and abandon.** Close with unsaved changes asks to Save draft, Discard or Keep editing. Escape behaves as Close. Closing never publishes. Abandoned, server-saved drafts feed the reminder policy.
10. **Final gate.** The last step is a full preview and a single explicit confirm button that names the consequence ("Publish survey", "Activate loyalty programme", "Send message"). It is never the same control as Save and continue.
11. **Title and header.** The route-derived title is unchanged. The dialog shows its own accessible title; no second page title in the header.
12. **Focus and keyboard.** Focus moves to the dialog title on open and to the step heading on step change; Escape closes; Tab order follows visual order; returns focus to the trigger on close.
13. **RTL and long labels.** Logical CSS properties only; 320 to 1920 px; 200% text; labels wrap, never truncate the action.
14. **Roles.** Owners and managers enter through the Dashboard. Cashiers keep Serve Customers and have no guided setup flows. Platform staff keep the Platform Console; guided flows do not appear there.

## 4. Pages that must not change
`app/login`, `app/loyalty/login` (account login, excluded), recovery flows, Serve Customers, Platform Console navigation, the cashier shell header.

## 5. Open decisions
D1 hamburger as contextual icon versus reuse of the Menu trigger, D2 sheet breakpoint, D3 whether tabs and the icon coexist, D4 desktop dialog width. Recommended defaults are stated above.
