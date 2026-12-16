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

## Status
| Item | Status |
|---|---|
| Engine, routes, migration 0177 | implemented, tested locally (unit 5904 pass; integration 10 pass) |
| Hosted CI | pending |
| Merged / deployed / activated / accepted | no |
| Migration 0177 on shared databases | NOT applied |
