# CX-LOYALTY-UNIFIED-01/02 — one "My Loyalty" page

Status: implemented, tested (unit, type, lint, local browser acceptance). Not CI verified, merged, deployed, activated or accepted.

## Purpose and scope
Owner-approved UX correction: "My customer QR" and "My loyalties" become one page, **My Loyalty** (`/loyalty/dashboard/loyalties`). UI composition and navigation only. No new customer identity or loyalty service; no change to loyalty calculations, balances, authentication or the QR token lifecycle.

## Page order (matches the approved first illustration)
1. Header "My Loyalty" (route-derived workspace title; one `sr-only` h1).
2. "My Tentaship QR" card: existing `CustomerQrDisplay` (token expiry, automatic renewal, enlarge, staff-assisted token) with a shield icon, a short caption and ONE expandable "QR display requirements" panel holding validity, renewal, the staff-assisted code and the privacy note ("a scan alone does not award points").
3. Memberships / Rewards / Coupons counters (existing streamed counters).
4. "+ Join a business" (existing `ScanBusinessCard`: camera, image selection, hardware scanner, pasted link; a scan only opens the business page). Open by default only for a customer with no membership.
5. "My cards & rewards" with the existing filters and business cards (branding, progress, rewards, coupons, redemption unchanged).
6. Recent loyalty activity (existing deferred panel).
7. "More" panel: Orphan settlements and Account links.

## Navigation
- `/loyalty/dashboard/qr` is now a redirect to `/loyalty/dashboard/loyalties`, preserving the query string (legacy deep links, invitation and check-in hand-offs keep working). It reads no customer data.
- The separate "My customer QR" item is removed from the menu and the bottom bar. Mobile tabs: My Loyalty, Community, Messages, Account (the existing menu tab). Permissions and customer authentication are untouched (layout gate unchanged).
- Duplicated QR link and redundant headings removed. The `card` guided tour keeps its id and stored progress and now targets My Loyalty.

## Wording reductions (EN source; ar/es/fr translated, 12 draft locales reconciled)
Shortened: page intro (removed), QR caption, join-a-business body and scanner hint, shared-balance note, business-hours note, recent-only note, activity description, auto-refresh and updated notices. Required privacy, consent and redemption text is kept: the "not awarded by scanning" statement sits under "QR display requirements"; joining stays voluntary.

## Locale governance
One new string (`customer.qrPage.requirements`) in 16 locale catalogues; the governed Batch 2 entry snapshot and the 12 draft shards were reconciled, the draft-locale revision hashes in the locale registry renewed (same Owner-activated unreviewed record, extended by one sentence). The twelve draft locales still carry their earlier translations of the eleven shortened strings (meaning unchanged); only the title ("Tentaship" product name) and the new key were retranslated. Follow-up: refresh those translations at the next locale batch.

## Evidence
Screenshots: `cx-loyalty-unified-screenshots/` (before: My customer QR, My loyalties; after: mobile EN/AR, desktop, Firefox, WebKit).
