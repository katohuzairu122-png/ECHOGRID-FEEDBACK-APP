# COMMUNITY-SCREEN-01C — Live Community Rules Checker in My Posts: implementation plan

Status: PLAN ONLY (documentation). Not authorized for implementation. Depends on SCREEN-01B (PR #850) being merged.

## 1. Purpose and scope
Show, inside Community → My Posts, a live password-strength-style checklist while a business writes a post: ten checks, each Passed / Needs correction / Checking / Review required, a progress indicator and actionable text. It is feedback only. **Manual administrator approval is unchanged**: submit still moves a draft to `awaiting_review`, and no verdict from this block publishes, approves or bypasses a platform rule. Heuristic results are never described as legal or safety certification.

## 2. Existing code to reuse (verified in the repository)
| Area | File | Use |
|---|---|---|
| Composer | `apps/web/src/app/dashboard/community/posts/posts-manager.tsx` (`PostComposer`, body state, `MAX`) | Mount the checklist beside the body field |
| Server actions | `apps/web/src/lib/actions/business-posts.ts` (`savePostAction`, `submitPostAction`) | Add one read-only `previewScreeningAction`; submit path untouched |
| Client helpers | `apps/web/src/lib/business-posts.ts` | Result types and view mapping |
| Checker | `packages/shared-types/src/community-screening.ts` | Types, check ids, status and verdict enums only; the browser does not compute the verdict |
| API | `POST /network/business-posts/screening/preview` (01B, flag `COMMUNITY_SCREENING_ENABLED`, off by default) | Authoritative result, `private, no-store` |

## 3. Design
- **Authority.** The server result is the only result. The browser may show instant local hints (length, obvious contact patterns) labelled "quick hint"; they never replace the server verdict and are never sent as a verdict (the 01B body schema has no verdict field).
- **Flow.** Debounced (about 600 ms) preview call on body, link and image changes; a request counter discards stale responses; the last good result stays visible with "Checking" while a new call runs.
- **Fail safe.** Control closed (404), timeout, 503 `SCREENING_UNAVAILABLE` or network error: show "Checking unavailable — you can still submit; an administrator reviews every post." Never show a green state on error.
- **States shown.** Per check: Passed, Needs correction (with the reason text and what to change), Checking, Review required. Overall: progress bar = passed / applicable checks; verdict text maps `eligible` to "Ready for review" while manual approval is in force (never "Published"), `correction_required` to "Fix N items", `review_required` to "An administrator will review this".
- **Submit.** Remains enabled only by existing rules. Correctable violations disable nothing new in 01C beyond a visible warning; the server's existing content rules still refuse invalid posts. (Option for Owner: block submit on `needs_correction` — default is warn only, so 01C changes no refusal behaviour.)
- **Recorded decision.** Optional call to `POST /:handle/screening` after a successful save, storing evidence for later blocks; not required for 01C and off unless the control is on.
- **Privacy.** Post text goes only to the Owner's own API; nothing is logged client-side or sent to a third party.
- **Accessibility.** `role="list"` of checks, `aria-live="polite"` summary, status conveyed by text and icon (not colour alone), keyboard reachable, reduced-motion safe progress bar, Day and Night themes with existing tokens, mobile-first stacking.
- **i18n.** New English keys need the 12-locale offline drafts for the `--require-complete` gate (`apps/web/localization-drafts/batch-2-claude`: `batches/bXX.json`, `scope.mjs`, `validate.mjs --write`, `scope.mjs --check`). Arabic strings avoid claims of coverage beyond the policy's "coverage limited" note.
- **Control.** The panel renders only when the server reports the control open; there is no new environment flag in 01C and nothing is added to wrangler `[vars]`.

## 4. Proposed sub-steps (each independently testable)
1. Web view-model and server action for the preview (unit tests, no UI).
2. Checklist component and progress indicator (component tests, all four states, a11y).
3. Mount in `PostComposer`, debounce and stale-response handling, fail-safe messaging.
4. i18n drafts for 12 locales and gate run.
5. Component and local browser acceptance (desktop and mobile, Day and Night, control closed and open) on a disposable stack.

## 5. Tests required
Unit: view mapping for every status and verdict, fail-safe on 404/503/timeout, stale response ignored, no verdict sent. Component: states, aria-live, keyboard. Local API plus web: control closed hides panel; open shows live results; submit still routes to manual approval; a forged client verdict is ignored. Regression: existing posting journey (`cp2-image-journey.local.spec.ts`) unchanged and green.

## 6. Prerequisites and open decisions
- PR #850 (SCREEN-01B) merged by the Owner; migration 0159 is only needed where the control is on.
- SCR-D1 to D4 and SCR-D8 are **not** needed to build 01C (it grants no publication authority) but are needed before SCREEN-01E. SCR-D3 (approved content policy) governs the wording shown for prohibited-content results; until then the built-in provisional policy text is labelled provisional.
- SCR-D5: images stay `review_required`.

## 7. Release control
Dedicated draft PR. No merge, deploy, shared-database migration or control activation without explicit Owner authorization. No change to production moderation rules.
