# QR-UX-01..09 — Branded QR enrollment and branch attribution (registered 2026-12-05)

Purpose: compact link presentation, a fixed print-ready A6 branded enrollment card, a universal business QR, and enrollment attribution, reusing the existing signed branch QR (`qr_codes`, `qr-token.ts`, `/loyalty/[token]`). No rebuild, no new loyalty engine, no new identity system.

## Reconciliation (verified in main 93d599e)
| Area | Existing | Gap |
|---|---|---|
| Branch QR | one active signed JWT per branch (`qr_codes`, unique active per branch+type); token carries `businessId` + `branchId`; resolution rejects tampered or revoked tokens (`QR_CODE_NOT_FOUND`) | none |
| Scan attribution | `qr_scan_events` per business/branch/qr, de-duplicated per client per bucket | no purchase/enrollment origin link |
| Enrollment | `/loyalty/[token]` -> `POST /qr/:token/scan` and the join flow; `JOIN_LOYALTY` action | no stored "enrolled via branch" field |
| Universal business QR | none; `qr_codes.branch_id` is NOT NULL; `/b/[handle]` public profile and `/loyalty/join` exist | needs a design decision and likely a migration |
| Payment methods | no authoritative per-business data | section omitted (never invented) |
| Logo | `business_appearance.logo_key` presets; `business_assets` (`card_logo`, `profile_logo`) | not yet wired into the card; monogram fallback used |

## Status
| ID | Status |
|---|---|
| QR-UX-01 compact link | IMPLEMENTED (`compact-copy-link.tsx`): one line, ellipsis, Copy copies the full URL, accessible confirmation, LTR URL in RTL pages |
| QR-UX-04 fixed A6 template | IMPLEMENTED (`lib/qr-print-template.ts`): 105x148 mm, business, branch or business-wide, scan to join, Scan/Join/Earn, optional payments, Tentaship text |
| QR-UX-05 brand integration | PARTIAL: safe monogram fallback, raster-only data-URI logo slot, long-name fit; asset-registry logo wiring NOT STARTED |
| QR-UX-06 payment methods | IMPLEMENTED as omit-unless-provided; no data source exists yet |
| QR-UX-07 print-ready SVG | IMPLEMENTED: self-contained, vector QR, 4-module quiet zone, no script or network; primary download; plain QR download retained |
| QR-UX-03 branch QR | EXISTING (signed branch token) + poster now encodes `/loyalty/[token]` |
| QR-UX-02 universal QR | NOT STARTED: owner decision needed (below) |
| QR-UX-08 attribution/analytics | NOT STARTED: needs enrollment-origin storage (migration, separate approval) |
| QR-UX-09 acceptance | PARTIAL: unit tests; physical print scan NOT PERFORMED (simulated renders are not physical acceptance) |

## Advice recorded (owner question)
Use both. The universal code serves ads, social media and the website; the branch code is the printed table card and is the only way to attribute onboarding to a branch. A customer joins ONE business-wide programme either way; the branch code only records where they joined. A single universal code alone cannot do branch attribution.

## Owner decisions needed
1. Approve a migration (separate approval) adding a business-level enrollment code (nullable branch) and an immutable enrolled-via-branch field on the membership.
2. Source of the printed programme name/description and payment methods (new owner-configured field, or omit).
3. Confirm the card colour scheme (dark teal / gold used as a neutral default; protected brand palette not altered).
