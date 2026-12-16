# PCC-OD04 Group 5: browser and accessibility fixtures (Shuffle discovery)

Status: PARTIAL. The redesigned Shuffle (discovery) screens are covered. The other four areas the directive named are NOT built in this block (see section 4). Automated evidence only: **no human screen-reader pass** (NVDA + Firefox, VoiceOver + Safari, TalkBack + Chrome all NOT RUN).

## 1. What was built
- `apps/web/e2e/components/discovery.spec.ts` with fixtures under `e2e/components/interactive/` (`discovery-entry.tsx`, `stub-discovery.ts`, `stub-navigation.ts`, a second build step in `build.mjs`) and `render-discovery-fixtures.vitest.ts`. The REAL customer preferences form and business participation form are hydrated in a browser with each language's real message catalogue and stubbed server actions; the analytics panel is a static render of its three states (shown, small-group hidden, advanced). Synthetic data only; no API, database or account is used (so no personal data exists).
- Run: `pnpm --filter @echo-grid-feedback/web test:components` (Chromium desktop and Pixel 7). Local runs used a scratch config with the installed Chromium; Firefox and WebKit used `playwright.g5-engines.config.ts` (not part of CI).

## 2. What each test proves (per interface language, 16 locales, LTR and RTL)
1. Customer form: nothing pre-selected, no coordinate or address field, exactly the chosen country, city and interest are submitted, translated saved and cleared messages, no horizontal overflow, no internal key or code visible.
2. Customer form failure: one translated alert and what the person typed is kept.
3. Business form: acknowledgement unticked by default, opt-in sends `opt_in`, withdrawal sends `withdraw`, an ineligible business cannot tick or submit.
4. Analytics: a small-group figure shows the translated "hidden" text and no number; advanced view hides the suppressed rows.
5. axe-core WCAG 2.2 AA in Day and Night at 390 px for en, fr, ar, ur and zh-Hans on every view.

## 3. Results (2026-12-16)
| Engine / viewport | Scope | Result |
|---|---|---|
| Chromium desktop and Pixel 7 | 16 locales, all tests (re-run after the fix) | 148 / 148 pass |
| Firefox desktop | en, ar, ur | all pass |
| WebKit desktop | en, ar, ur | 17 of 18 pass. FAIL: en, Night, axe `color-contrast` on the native country `<select>` (reported foreground #0f172a on #031824). Not reproducible when that test runs alone or first; computed styles in the page are light text on dark. Treated as an unresolved, order-dependent WebKit result and NOT claimed as fixed or explained |

**Defect found and fixed by this work.** The customer preferences form lost what the person typed whenever a save failed (React resets uncontrolled fields after a form action completes). The fields are now controlled and remounted after each completed action (a form reset can also un-tick a controlled checkbox without React noticing, found while writing the regression test); a unit test and the browser test (city and interest kept after a failed save) cover it.

## 4. Not covered (honest scope)
Disposable full-stack fixtures with synthetic accounts for the business dashboard, Customer Community, customer loyalty and cashier operations are NOT built in this block, nor a full-stack Shuffle journey (customer feed through the API). Existing coverage for those areas remains what it was (component and Chromium specs from earlier blocks). Day/Night here uses the workspace theme tokens on the component, not the full application shell. The discovery navigation links do not exist yet (R14), so no navigation journey is possible. The 12 machine-drafted locales appear in the layout and overflow checks only; this is not linguistic review.

Web checks after the fix: tsc and eslint clean; `src/app/loyalty` and `src/i18n` unit tests 593 / 593 pass.
