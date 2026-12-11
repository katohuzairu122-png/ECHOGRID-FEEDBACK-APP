# COMMUNITY-SCREEN-01C — Live rules checklist in My Posts

**Status: IMPLEMENTED and TESTED locally. Not CI verified, not merged, not deployed, not activated. Changes NO publication authority.** Follows `COMMUNITY_SCREEN_01C_IMPLEMENTATION_PLAN.md` and the Owner decision record SCR-OWNER-2026-12-11 (implementation order step 1). The checklist is automated guidance, not legal, safety or compliance certification.

## 1. Purpose and scope
Show a business, while it writes a Community post, which rules checks pass and what to fix, using the server preview route from SCREEN-01B. Out of scope: contextual assessment (01D), direct publication (01E), reports (01F), appeals and administrator console (01G). Manual platform approval is unchanged.

## 2. Components
| Component | Location | Notes |
|---|---|---|
| View model | `apps/web/src/lib/community-screening-view.ts` | Strict `parseScreeningResult` (all 10 checks once, known statuses, reasons, verdict, progress; anything else returns null, never a pass) and `viewScreening` (applicable checks, counts, corrections). 600 ms debounce constant. |
| Server action | `apps/web/src/lib/actions/business-posts.ts` (`previewScreeningAction`) | POSTs to `/network/business-posts/screening/preview`, 8 s timeout. 404/403 → `closed`; error, timeout or malformed answer → `unavailable`. |
| Checklist | `apps/web/src/app/dashboard/community/posts/community-rules-checklist.tsx` | Debounced, stale answers discarded by sequence counter. Renders nothing when closed; "not available right now" (no checks) when unavailable. Progress bar, `aria-live` verdict, per-check text status + actionable reason, disclaimer. Never computes a verdict, submits or publishes. |
| Composer | `posts-manager.tsx` | Link and language are controlled state feeding the checklist. |
| Messages | `messages/{en,fr,es,ar}/businessCommunity.json` (`posts.screening`, 43 keys) | fr/es/ar are machine-assisted drafts, not approved translations. |
| Locale drafts | `localization-drafts/batch-2-entry/*` (12 locales), `scripts/i18n-batch2-drafts.mjs`, `batch2-entry-drafts.test.ts` | Same 43 keys; pinned counts 3205/38460 → 3248/38976 (gate maintenance, not weakened). Drafts not activated. |

## 3. Security and correctness properties
- The browser sends only post fields; no verdict or check result ever goes to the server, and the verdict shown is the server's.
- Control `COMMUNITY_SCREENING_ENABLED` unchanged and still off by default; closed hides the panel entirely.
- Unknown or malformed server answers fail to "unavailable", never to "eligible".
- The "eligible" wording is "No problems found. Ready to submit for review." It does not say published or approved. Submit still goes to `awaiting_review`.
- No post text is stored by the preview; no new route, migration or permission.

## 4. Known limits
- Arabic/RTL and Night theme were not exercised in the browser acceptance (RTL layout covered only by message tests).
- Contextual assessment, reports and appeals are not present; the footnote does not promise them.
- Preview relies on the global API rate limiter; a dedicated limiter remains a later consideration.

## 5. Tests (local)
- Web unit/component: view model 14, checklist 8; full `apps/web` suite 290 files / 2472 tests passed.
- i18n gates and draft coverage scripts pass; `tsc --noEmit` and ESLint clean.
- Contract check: 25 real preview responses from the 01B API integration suite parsed 25/25.
- Real-server browser acceptance (disposable DB, local API with flags on, `community-rules-checker.local.spec.ts`): 3/3 — clean post, phone-number correction and fix, off-domain link, submit stays `awaiting_review`, 390 px layout without horizontal overflow. Local-only, not in hosted CI.

## 6. Release control
No migration. Web-only change inert while `COMMUNITY_SCREENING_ENABLED` is unset on the API. Rollback: revert the PR or leave the control off.

## 7. Changelog
- 2026-12-11: SCREEN-01C created.
