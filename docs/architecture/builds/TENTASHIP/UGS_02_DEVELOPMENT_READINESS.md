# TENTASHIP-UGS-02 — guidance across devices, browsers and join links

Owner decision 2026-12-21: "All five parts" of the proposed UGS-02 scope. One pull request for the Owner's merge; no deployment; the migration
runs only on disposable local and CI test databases; no shared database is changed; no feature is activated.

| Part | Status | What exists |
| --- | --- | --- |
| 1. Progress across devices | implemented, tested | Migration `0194_ugs_guidance_progress` (two new tables, nothing else): `staff_guidance_progress` (per person and business) and `customer_guidance_progress` (per customer; listed in the customer-data inventory). `GET/PUT /api/v1/staff-guidance-progress` and `/customer-guidance-progress`, strict zod schema (`packages/shared-types/src/guidance.ts`), 16 KB cap, optimistic revision (a stale device receives the newer copy and merges). Only durable progress is stored (paused, last step, tutorials, suggestion switch, offered pages); never the tour in progress or the observed activation state. Impersonated sessions read only. The browser copy stays the working copy; the account copy is read with the page and applied before any guide decides to open; an older copy never overwrites a newer one. Viewing pages writes nothing: a save happens only when a choice changes (tutorial step, paused guide, suggestions switch); pages that offered a tutorial travel with the next such save, so an offer seen on one device can appear once on another until then. |
| 2. End-to-end browser tests | implemented, tested (Chromium, local) | `e2e/guidance-ugs02.spec.ts`: a new business completes all five steps and sees "Your loyalty programme is ready."; a business-code cashier lands on Serve customers with counter navigation only; a guide paused in one browser stays paused in a second browser; a join link survives customer sign-in and never leaves the site. Defect found and fixed: the business guide unmounted on its own post-activation refresh, so the "ready" screen never showed. |
| 3. More browsers | implemented; mobile Chrome tested locally; Firefox, WebKit, iPhone profile: CI only | `playwright.ugs.config.ts` (desktop Chromium, Firefox, WebKit; Pixel 7; iPhone 14) and workflow `ugs-guidance-browsers.yml` on a disposable Postgres. `e2e/guidance-pwa.spec.ts` checks the linked manifest, 192/512 icons, the service worker and the offline page. Firefox and WebKit cannot be downloaded in the development container. |
| 4. Join by link | implemented, tested | Activation shows the business's guided join link (`/loyalty/dashboard/loyalties?join=<token>`) with Copy. The page passes on only a well-formed business code; the API verifies it like a scanned QR; joining still needs explicit consent; no record is created by opening the link. |
| 5. Discover fallback | implemented, tested (unit) | When Discover is unavailable (`TENTASHIP_SHUFFLE_ENABLED` off) or finds nothing, it links to the join guide. No flag changed. |

Translations: 5 new guidance strings in en/es/fr/ar and the 12 batch-2 draft locales (AI-drafted, unreviewed; revision hashes renewed in
`locale-registry.ts`, availability unchanged).

Not done here: human review of the 12 draft locales; a customer-side end-to-end join through the real OTP sign-in (needs the approved test
mailbox); CI verification, merge, deployment, shared-database migration, activation and acceptance.
