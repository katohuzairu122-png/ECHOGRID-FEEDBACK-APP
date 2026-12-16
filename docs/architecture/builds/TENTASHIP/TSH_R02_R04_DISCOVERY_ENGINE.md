# TSH-R02 / R03 / R04: Tentaship Shuffle discovery engine (eligibility, ranking, modes)

Owner authorization: TSH-OD-02 (2026-12-16). Status words are strict: see the table at the end.

## Purpose and boundaries
Tentaship Shuffle is a non-prize business discovery engine. It creates no entries, invitations, winner selections, allocations or prize notifications and never writes `shuffle_drop_allocations` (asserted by the integration test). Prize-era tables and records are untouched; their state-changing routes answer 409 `SHUFFLE_PRIZE_RETIRED` (R01). Drops are not changed or activated. Control: `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` (exactly `"true"`, disabled by default, not in any committed Worker config); every route answers a generic 404 first when off.

## R02 Eligibility (live data, re-checked on every request)
A business is discoverable only if ALL hold: `businesses.status = 'active'`; a published public profile (`publication_state = 'published'` with a published revision); a category set; and an explicit opt-in row `discovery_business_participation.status = 'participating'`. Opt-in needs `profile:edit`, business-wide access and `acknowledgeDisclosure: true`; it records the disclosure version label (`tsh-discovery-draft-1`), user and time; withdrawal is immediate. **The disclosure wording is not Owner/legal approved: the label identifies a draft only.** Ineligible businesses get 409 `DISCOVERY_NOT_ELIGIBLE` with reason codes. Basic participation is free: no entitlement is checked.

## R03 Ranking model (`ranking.ts`, pure, pinned by `ranking.test.ts`)
Constants, not runtime-editable, not exposed by any API:

| Factor | Effect |
|---|---|
| Category matches a selected interest | +40 |
| Selected country and city match a published business location | +25 (country only: +12) |
| Existing relationship (follow or active membership) | +5 |
| Newcomer (opted in within 30 days) | +10 |
| Shown to this customer in the last 14 days | -10 per exposure, capped at -30 |
| Shown within the last 24 hours | additional -20 |
| Diversity: already-selected business of the same category | -8 each (greedy re-rank) |
| Seeded tie-break jitter (per customer, hour and mode) | 0 to <3 |

There is no payment, plan, sponsorship or entitlement input; the candidate type has no such field (tested). Randomness is a bounded tie-break only. Each result carries reason codes (`CATEGORY_MATCH`, `LOCAL_CITY`, `LOCAL_COUNTRY`, `RELATIONSHIP`, `NEWCOMER`, `RECENTLY_SHOWN`, `DIVERSITY_ADJUSTED`, `EXPLORE`). Page size 12, maximum 24. Exposure retention 90 days (`purgeExpiredExposures`; **no scheduler is wired yet**).

## R04 Modes
`business` (all eligible); `local` (needs the customer's chosen country); `interest` (selected categories; unrestricted when none chosen); `network` (active B2B partners of businesses the customer already follows or belongs to, excluding those); `b2b` (business workspace: other participating businesses holding an active B2B participation, excluding itself and current partners).

## Routes
Customer (`/api/v1/customer-discovery`): `GET /categories`, `GET|PUT|DELETE /preferences`, `GET /feed?mode=`, `POST /exposures/:id/open`. Business (`/api/v1/business-discovery`): `GET|PUT|DELETE /participation`, `GET /b2b` (`b2b:view`). Responses expose the public profile handle, name, summary and category only: never a business id, contact data or street address.

## R09 data governance (implemented part)
Location is voluntary text (ISO country, city, optional region; unknown keys such as coordinates are rejected; DB checks enforce shape). Interests come from the active business category catalogue. Nothing is inferred. Customers can change or remove everything (`DELETE /preferences` also clears exposure history) and all rows cascade with the customer. The three tables are registered in `customer-data-inventory.ts` (machine-checked against the live catalogue). **Gap, stated plainly:** the repository has no automated account-export builder (privacy rights requests are manual records); `GET /preferences` is the in-product access path. Privacy notice wording and legal reconciliation (R10, L-1 to L-6) are NOT done here and need Owner/legal input.

## R05 / R06 screens (Batch 3)
Customer: `/loyalty/dashboard/discover` (modes as links, cards with the reason a business is shown, voluntary location and interests form, one-button removal, plain "how it works" and fairness text). Business: `/dashboard/discovery` (participation status with eligibility problems, unticked acknowledgement before opt-in, one-click withdrawal, B2B list). Both show "Not available yet" while the API answers its generic 404, so nothing appears until the Owner activates `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED`. **No navigation entry is added yet**: the links are added at release preparation (R14) so a disabled feature is not advertised. No prize, draw, entry or winner wording appears anywhere. Interest and country choices come from the authoritative category catalogue and `Intl.DisplayNames`.

Localization: 69 new keys under `common.discovery.*` (customer, business, shared) in en, fr, es, ar plus 12 machine-drafted locales (`b8q-shuffle-discovery.json`). The 12 drafts and the fr/es/ar texts are NOT human reviewed; the Luganda, Swahili and Urdu drafts in particular need review before any activation claim. The business disclosure paragraph and the acknowledgement sentence are product copy, not Owner-approved legal text, and must be reviewed with the legal reconciliation (R10). Locale revision hashes were regenerated.

## R07 commercial integration and R08 analytics (Batch 4)
**Entitlement.** Basic participation, discovery and basic results (people reached and times shown) are free: no entitlement is checked. The advanced view (opened, follow conversion, per-mode reach) reuses the EXISTING catalogue key `analytics_advanced` through `requireEntitlement`, which maps to the approved plans in `approved-plans.ts` (Growth and above, matching the `analytics_advanced` row of `OWNER_RULINGS_CCP_PHASE2_2026-12-03.md`). Integration test: with enforcement on, Starter and no subscription are refused (403 `ENTITLEMENT_REQUIRED`, no plan or price named) and Growth is allowed; with enforcement off (the committed default) nothing changes. **No new price, plan, subscription, Stripe product or sold exposure was created.** *Owner confirmation requested:* the key's only existing consumer is loyalty analytics; its catalogue name and ruling are generic ("advanced analytics"), so reuse is consistent with the approved meaning, but the Owner should confirm that discovery results belong under it. If not, the route needs one line changed.

**Analytics (R08).** `GET /business-discovery/analytics` and `/analytics/advanced` (permission `analytics:view`, business-wide). Aggregates of DISTINCT customers over 7, 30 or 90 days. Suppression reuses the Business Community rule and its configuration (`resolveMinimumGroupSize`, floor 10): the whole result is hidden when fewer than the minimum distinct customers saw the business, and each secondary figure (opened, followed, per mode) is hidden on its own so a small subgroup cannot be inferred. Conversion = a follow created within 7 days AFTER the exposure (a follow before the exposure does not count). No customer or exposure row is ever returned. The business page shows the figures, a clear "hidden" label, and a locked-note for plans without the advanced view. 18 more localized keys (87 in total).

## Status
| Item | Status |
|---|---|
| Engine, routes, migration 0177 | implemented, tested locally (unit 5904 pass; integration 10 pass) |
| R07 entitlement reuse, R08 aggregated analytics, results panel, 18 more keys | implemented; unit (suppression), integration (11 tests incl. Starter/Growth/none) and parser tests pass locally; Owner confirmation of key reuse requested |
| R05/R06 screens and 69 localized keys | implemented; unit and component tests pass locally; no real-browser, RTL, Day/Night or screen-reader pass yet |
| Hosted CI | pending |
| Merged / deployed / activated / accepted | no |
| Migration 0177 on shared databases | NOT applied |

## Batch 5 — R11 to R14 (status)

| Item | Result |
|---|---|
| R11 PCC integration | The existing loyalty/network overview (`/api/v1/platform/command-centre/loyalty`, admin-only, already in the authorization matrix test) now reports `controls.discovery` from `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` (exactly `"true"`), shown beside Badges, Shuffle and Drops in the controls card, labelled with the existing translated discovery title. No new route, no new role, counts only. Integration test asserts off and on. A dedicated PCC discovery workspace with participation counts is NOT built (needs its own authorization row). |
| R12 localization | The 87 discovery keys exist in en/fr/es/ar plus 12 machine-drafted locales; the batch-2 gates pass. The 12 are `unreviewed`; no human linguistic review is claimed. No new strings were added in Batch 5. |
| R13 acceptance | Evidence is the existing suites: ranking and analytics unit tests (no payment input, suppression), 11 real-Postgres integration tests (gate 404, auth, no id/contact leakage, voluntary data, withdrawal, cascade, no `shuffle_drop_allocations` writes, entitlement), runtime-role least privilege (16) and customer-data inventory (2). All pass locally. No browser, RTL, Day/Night or screen-reader pass (Group 5, pending). |
| R14 release preparation | Navigation links are deliberately NOT added: the pages answer "Not available yet" while the control is off, so a link would advertise an inactive feature, and a gated link needs a server-side control read plus localized nav labels. To add at activation, with the Owner's instruction. The control is not in `wrangler.toml`. Migration 0177 is not applied to any shared database. |
