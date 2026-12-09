# I18N-B2-B6 — Inventory of user-facing copy outside the translation catalogue

Purpose: separate real missing localization from intentionally language-neutral or policy-held text, for the 12 offline draft locales (hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id, zh-Hans). Source: `apps/web/localization-drafts/batch-2-claude/inventory.mjs` (offline, heuristic, not imported by the application). Full findings with file and line: `apps/web/localization-drafts/batch-2-claude/outside-catalogue-inventory.json`.

Method and limits: a regex scan of 451 non-test `.tsx` files under `apps/web/src` for JSX text nodes and `aria-label`, `placeholder`, `title`, `alt` and `label` literals, with comments blanked. It is a **lower-bound heuristic**: it does not see strings built in `.ts` files, template literals with expressions, server error messages, emails, PDFs or API responses. Counts are findings, not unique strings, and a handful of residual false positives is possible. Nothing here changes behaviour; no copy was moved into the catalogue.

## Totals (277 findings)

| Class | Count | Meaning |
|---|---:|---|
| missing-localization | 190 | Visible English copy hard-coded in a component; needs catalogue keys in a later, separately authorized block |
| legal-english-pending-counsel | 67 | Privacy, Terms, Refunds, Cookies, Support and legal shell. Held in English on purpose until counsel approves wording per language |
| invariant | 18 | Example phone numbers, `https://`, country codes, codes, e-mail placeholders, brand strings. Language-neutral |
| brand-asset | 2 | "Tenta" / "ship" wordmark halves in the protected logo. Not translated |


## Missing localization by area

| Area | Findings | Files |
|---|---:|---:|
| Platform admin pages (app/platform) | 64 | 9 |
| Dot-owned (loyalty, feedback, analytics, notifications, Community): not this workstream | 49 | 13 |
| Business dashboard pages (app/dashboard) | 46 | 8 |
| Public, sign-in and error pages (app/) | 19 | 7 |
| Shared components (components/) | 12 | 5 |

### Platform admin pages (app/platform)

| File | n | Examples |
|---|---:|---|
| `app/platform/network-moderation/workspace.tsx` | 29 | “Moderation reason”; “Choose a reason”; “Post handle” |
| `app/platform/network-moderation/drafts/page.tsx` | 8 | “Saved draft pages”; “Back to moderation”; “Saved drafts” |
| `app/platform/network-moderation/history/page.tsx` | 8 | “Moderation records, newest first”; “Moderation history pages”; “Back to moderation” |
| `app/platform/network-moderation/page.tsx` | 5 | “Moderation history”; “Community moderation”; “Pending approval” |
| `app/platform/tentaship/campaigns-view.tsx` | 5 | “Tentaship Shuffle campaigns”; “Read-only. Campaigns cannot be released or ope”; “Campaigns could not be loaded.” |
| `app/platform/business-network/[reportId]/page.tsx` | 4 | “Reason”; “Status”; “Reporter business” |
| `app/platform/billing/plans/plan-form-dialog.tsx` | 3 | “growth”; “price_...”; “price_...” |
| `app/platform/network-moderation/drafts/loading.tsx` | 1 | “Loading saved drafts…” |
| `app/platform/network-moderation/history/loading.tsx` | 1 | “Loading moderation history…” |

### Dot-owned (loyalty, feedback, analytics, notifications, Community): not this workstream

| File | n | Examples |
|---|---:|---|
| `components/customer-qr-actions.tsx` | 10 | “Branch activities”; “Server-authorized branch activities”; “Leave feedback” |
| `app/loyalty/dashboard/settlements/settlement-access-form.tsx` | 8 | “Receiving business’s existing QR token”; “Review receiving business”; “I authorize this business to view this claim’s” |
| `app/loyalty/dashboard/settlements/[settlementId]/settlement-review-form.tsx` | 7 | “I have reviewed this exact benefit and authori”; “Authorize completion”; “Awaiting independent receiving-business accept” |
| `app/loyalty/dashboard/settlements/page.tsx` | 7 | “Claim pages”; “Orphan reward settlement”; “Only eligible issued rewards can be settled. T” |
| `app/feedback/[token]/feedback-form.tsx` | 4 | “Select”; “Yes”; “No” |
| `app/dashboard/feedback/forms/page.tsx` | 3 | “Feedback forms”; “Publish immutable question sets and assign the”; “Create a new version” |
| `app/feedback/[token]/page.tsx` | 3 | “Branch QR actions”; “Tentaship · Branch engagement”; “Choose how you want to engage. Loyalty partici” |
| `app/loyalty/dashboard/settlements/[settlementId]/page.tsx` | 2 | “Review orphan settlement”; “Business acceptance and your completion consen” |
| `app/dashboard/analytics/search/search-filters.tsx` | 1 | “e.g. slow service” |
| `app/dashboard/loyalty/scan/page.tsx` | 1 | “Select a business to continue.” |
| `app/dashboard/loyalty/tiers/tier-form-dialog.tsx` | 1 | “Gold” |
| `app/loyalty/[token]/checkin-panel.tsx` | 1 | “Community” |
| `app/loyalty/dashboard/[businessId]/page.tsx` | 1 | “0), customerApiFetch” |

### Business dashboard pages (app/dashboard)

| File | n | Examples |
|---|---:|---|
| `app/dashboard/settlements/business-settlement-form.tsx` | 17 | “Authorized business or branch”; “Load authorized settlement queue”; “Customer-provided settlement reference” |
| `app/dashboard/settings/team/page.tsx` | 13 | “Revoke access”; “Resend”; “Cancel” |
| `app/dashboard/settings/team/invite-form.tsx` | 4 | “Email”; “Role”; “Access” |
| `app/dashboard/network/business/[handle]/page.tsx` | 3 | “Business Network access is not available for y”; “Locations”; “unauthorized content” |
| `app/dashboard/settlements/page.tsx` | 3 | “Select a receiving business.”; “Receiving-business orphan settlement”; “This workflow settles issued orphan rewards. I” |
| `app/dashboard/business-switcher.tsx` | 2 | “Business”; “Switch” |
| `app/dashboard/network/[partnershipId]/page.tsx` | 2 | “Business Network access is not available for y”; “← Business Network” |
| `app/dashboard/network/page.tsx` | 2 | “Business Network access is not available for y”; “unauthorized content” |

### Public, sign-in and error pages (app/)

| File | n | Examples |
|---|---:|---|
| `app/invite/[token]/page.tsx` | 4 | “Join this Tentaship team”; “Accept the invitation using the account with t”; “Log in to accept” |
| `app/signup/signup-form.tsx` | 4 | “Check”; “for a verification link. It expires in 60 minu”; “If this address has a pending account, a new l” |
| `app/global-error.tsx` | 3 | “Something went wrong”; “Tentaship could not load this page. Try again,”; “Try again” |
| `app/verify-email/page.tsx` | 3 | “Verify your business email”; “Request a new verification link from the signu”; “Return to business signup” |
| `app/_social-image.tsx` | 2 | “One account. Every loyalty.”; “An INFINICUS Company” |
| `app/verify-email/verify-email-form.tsx` | 2 | “Your email is verified. You can now sign in to”; “Continue to login” |
| `app/b/[handle]/page.tsx` | 1 | “Tentaship home” |

### Shared components (components/)

| File | n | Examples |
|---|---:|---|
| `components/brand/app-footer.tsx` | 8 | “Support and legal”; “An”; “Company” |
| `components/brand/powered-by-footer.tsx` | 1 | “Powered by” |
| `components/landing/product-previews.tsx` | 1 | “Alex” |
| `components/settlement-qr-entry.tsx` | 1 | “Request consented orphan reward settlement” |
| `components/ui/star-rating.tsx` | 1 | “Rating” |

## Legal and policy pages (held in English)

`app/privacy`, `app/terms`, `app/refunds`, `app/cookies`, `app/support` and `components/legal/*` render fixed English text (67 findings). They are not machine-translated: contractual and consent wording needs legal approval in each language before it can ship. Tracked under the legal-drafts work, not Part B.

## Notes for the next localization block (needs Owner authorization)

1. The platform admin and business dashboard pages above are the largest real gap that is in this workstream's remit (the 5 namespaces already cover the catalogue copy; these are components that bypass it).
2. Dot-owned areas must be handled by Dot; they are listed only so the gap is visible.
3. `app/global-error.tsx` and `app/_social-image.tsx` render outside the normal provider tree; they need a deliberate decision (locale cookie read vs English fallback) rather than a plain key swap.
4. `option value` labels such as "unauthorized content" and role/status names should be moved with the surrounding component, keeping the stored values unchanged.
