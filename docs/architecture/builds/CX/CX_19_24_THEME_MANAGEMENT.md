# CX-20 to CX-24: shared Day/Night theme (2026-12-01)

Status: IMPLEMENTED and locally verified (web unit suite, typecheck, Chromium screenshots). Installed-device PWA acceptance NOT performed.

## What was found on `main` (c93a7e3)
- A workspace token system already existed (`[data-ws-theme='dark'|'light']` in `globals.css`, tested for WCAG AA) but dark was hard-wired and nothing could switch it.
- The landing page ignored the theme (dark photographic hero over fixed white sections). Public sign-in pages, the cashier app and the PWA manifest (`background_color: #ffffff`) were independent of it.
- Legacy "Echo Grid" labels seen in the affected interfaces (recorded for BRAND-01, not changed): landing logo, hero copy and the phone/QR illustrations ("Echo Grid", "Give Feedback"); cashier sign-in ("Echo Grid staff account"); page titles and `appleWebApp.title`.

## Design
One preference (`light | dark | system`, default `system`) stored in the non-sensitive cookie `tentaship-theme` (1 year, SameSite=Lax; no credentials). A tiny inline script in the root layout sets `html[data-theme]` before first paint (no flash); `ThemeProvider` keeps it in sync, follows the device while on `system`, and updates the browser/PWA `theme-color`. The existing workspace token sets also answer to `html[data-theme]`, so one switch themes the business dashboard, customer account, platform console and cashier app. The landing page gains a scoped Night override (hero, phone, QR stand and dashboard preview stay illustrations). QR codes are never inverted. Sign-out does not clear the preference.

## Toggle placement
Landing header (desktop and a mobile header button), the shared workspace header (business, customer, platform), the cashier layout. Profile settings reaches the same switch through the workspace header.

## Not done / needs owner or device
Authenticated screens in Day mode were verified through the token tests only, not page by page; installed-PWA behaviour needs a real device; the cashier static manifest keeps its colours; a per-account synchronised preference is not built (device-level only).
