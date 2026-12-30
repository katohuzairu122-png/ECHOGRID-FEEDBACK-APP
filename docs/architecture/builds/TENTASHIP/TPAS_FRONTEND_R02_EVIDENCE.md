# TPAS-F R02 — frontend architecture, navigation, and performance evidence
Owner directive 2026-12-30 · Loyalty only · Backend Claude work order #1090 · Frontend #1091 · Draft #1092.

## Actual source baseline (not runtime)
Reference main: `2589466099b4ae8281318786e6a871cebe8befe6`. Full root layout transmits messages loaded from 15 namespaces. Measured minified UTF-8 JSON (not compressed wire bytes or an HTML/RSC measurement):
| Locale | Total bytes | Loyalty namespace bytes |
|---|---:|---:|
| en | 322453 | 129766 |
| fr | 373615 | 150754 |
| es | 354038 | 142183 |
| ar | 440219 | 178647 |

The existing root path-dependent pruning formerly broke landing-to-sign-in client navigation. Do not restore it. Proper namespace trimming requires inventory of all client hooks and explicit route/segment providers with navigation, draft locale, and dynamic key coverage. No root catalogue change is claimed in this draft.

## Implemented in the draft
- Five group links (Overview, Programmes, Members, Cards & Rewards, Activity) with only active group subroutes visible. Keep existing configured Card/unconfigured Programme landing. Overview contains working workspaces plus a streaming current programme status read for authorized programme managers only; no fabricated figures, and advanced analytics remains a business Insights workspace.
- Keep previous 17 route entries available through grouped Loyalty, existing Serve Customers, or business menu (communication and automation, customer segments, integrations and kiosks, loyalty analytics). Legacy URLs, API permissions, guidance eligibility and route gates are retained; no duplicate home shortcut tiles. Camera boundary navigation uses full documents.
- Shared workspace flex footer from R01 and visible compact mobile brand using the approved mark/wordmark; desktop sidebar unchanged.
- Feature-local loading boundary, reuse of the server-resolved navigation registry; parallel independent translation/identity/navigation reads, programme dependent reads, and card image-picker vs programme/design pipeline. Preserve all auth gates, refusal states, and design-first feature flag behavior.
- Group labels in en/fr/es/ar and the twelve draft-language catalogues; update the scoped English snapshot to match, without activating new locales.
- Added/update unit, component and W4/e2e assertions for new navigation, relocated routes, card request independence, camera path handling, mobile logo and short footer. These were not run as a full suite in the current environment.

## Test evidence
1. Local Node 24.24.0 strip-types execution of the actual pure navigation module passed 12 assertions including five sections, preservation of every one of 17 legacy destinations, nested active state and no empty unauthorized groups.
2. Source JSON round-trip preserved every old translation key/value and added exactly six strings for each en/fr/es/ar plus the twelve draft languages. Scoped English snapshot updated with the identical six source strings (4,397 → 4,403 scoped keys; 52,764 → 52,836 checked draft strings). Exact-count tests are updated to the verified count. Ran the repository's `validateDraft` implementation against the six added labels for all twelve locales in local Node: 72/72 passed. Full combined catalogue validation remains a hosted gate. Initial hosted localization candidate failed because the draft snapshots were missing these keys; the targeted correction is awaiting hosted revalidation. Draft copy is not human-reviewed or approved for activation.
3. Local checkout blocked: GitHub git remote SSL certificate chain failure; no full repository dependency install/test run. Browser binary unavailable previously. No authenticated live staging measurements, no CI-green claim at authoring.

## R02 correction pass (initial candidate 1906788625ae7f621c238661667943b1b4976259)
- Hosted initial candidate: 31/35 Actions runs succeeded, three failed and W4 was cancelled. CircleCI API, integration-b2b and lint/typecheck succeeded; web unit check failed. The large web-unit log could not be recovered via the connector, so other failures are not ruled out.
- Initial full-app localization candidate failed on the missing six scoped keys across twelve draft catalogues (now reconciled). The exact-count assertions also needed updating.
- CI/CD browser acceptance had two persistent failures: duplicated "Analytics" sidebar label and earning-settings test selecting two programme template inputs before the intended navigation settled; five further browser tests were flaky on retry. Changed the secondary label to composed localized "Loyalty · Analytics", kept the existing route, explicitly wait for the settings route and target the actual settings input. The initial UX owner acceptance observed the new mobile header at 77 px against its 64 px requirement; the wordmark now lives inside the existing title column, not a separate row. The 64 px and overflow checks remain intact. Added branding assertions for mobile authenticated routes.
- Secondary relocated links retain client navigation but suppress eager Next Link prefetch; primary links retain the existing policy, and camera boundaries still require a full document. This is a bounded frontend optimization, not proof that it caused the CI rate-limit errors.
- The logs also reported disposable-stack rate limiting (429), stream aborts and cashier phone-country hydration mismatches. No API rate limit or security policy is loosened. Their cause and impact need further investigation; coordinate request latency with backend work order #1090. No candidate runtime speed or release readiness claim until clean reruns and staging timings.
 
## Required acceptance, no production access or load testing
Run on the authorized synthetic local test environment or protected staging after Owner-approved deployment. Keep credentials local, no storage state or real personal data committed.
- `pnpm --filter @echo-grid-feedback/web typecheck`, `pnpm --filter @echo-grid-feedback/web test`, repo-defined Playwright and W4 acceptance commands. Verify auth, camera boundary, role-isolation, RTL/theme, legacy deep links and footer in short and long pages at 320–1920px; mobile safe area.
- For before/after, use identical synthetic account/business/data, browser build, device profile, network conditions and protected environment. Record baseline and candidate commit/worker. Capture browser Network waterfall (document/RSC request, response start, byte transfer, JS/language bytes), Performance trace and time from actual click to visible new heading and usable primary content. Use cold visits in new contexts and warm client-side transitions (Loyalty entry -> Card/Programme, Members, Cards & Rewards, Activity, Overview, Dashboard); 10–20 serial paired samples per route, no stress testing. Record p50/p95 tap-to-content and TTFB, p75 INP/LCP, retained shell, pending/error UI and any full document loads. Separate expected camera full loads. No actual numbers or baseline pass until collected.
- Cross-check API/Neon timing evidence with Claude #1090. Target 100 ms visible feedback, 0.5–1s warm content, INP ≤200 ms/LCP ≤2.5 s at p75. These are goals, not achieved measurements.
- Deferred: safe per-segment client translation providers; real browser/device benchmarking and full CI; visual review and integration; explicit staging and release approvals.

No changes to production, migration, feature activation, financial state, or backend contract. No merge authorization inferred from this draft.
