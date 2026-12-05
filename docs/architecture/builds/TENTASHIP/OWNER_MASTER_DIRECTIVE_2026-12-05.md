# Tentaship Master Owner Directive (2026-12-05): authoritative register

Authority: Project Owner. This records the directive's rulings and the engineering status of each phase. It is a register, not a release. Nothing here is merged, deployed or activated.

## 1. Rulings recorded (consolidated, supersede earlier proposals)

| Ruling | Value |
|---|---|
| Monthly prices (integer cents) | Free 0; Starter 2000; Growth 6000; Business 9990; Enterprise contractual |
| Annual prices | None approved (stored as unset) |
| Starter capacity | 100 unique enrolled customers per business, across branches and programmes |
| Higher-plan capacity (prepare, do NOT enforce in production) | Growth 1,000; Business 5,000; Enterprise contractual |
| Capacity warnings | 80 warning; 90 upgrade recommendation; 95 prominent; 100 reached |
| B2B | Discoverability and basic discovery free; full commercial information and private commercial engagement require Growth or higher |
| Customer private messaging | Permanently prohibited (guard test COM-LIVE-22 in PR #772) |
| Amendments | AM-01..AM-07 approved (B2B media; pre-partnership inquiries; published commercial contact; S9-D11 entitlement; customer content classes; blocking/reporting; verified purchase reviews) |
| Community defaults | Customer discoverability hidden until opt-in; one-way follows; bio 160 characters; in-app sharing only |

## 2. Inconsistencies in the directive, and how they were resolved

1. **Starter price.** Section C1, N1, Phase 03 and the Final Declaration say $20. Section D2 says "$30.00". Four statements say $20 and the Final Declaration is explicit, so $20 was applied. **Owner: confirm $20.**
2. **Starter purpose vs limit.** D2 says "establish the first 150 customer relationships" but the approved cap is 100. The approved cap (D6, D7, N2, Final Declaration) is used. **Owner: confirm 100.**
3. **Annual prices.** The old annual prices ($90/$290/$590) belong to the superseded monthly prices. No new annual price was approved, so annual is unset (no annual offering) rather than invented.
4. **Production permission repair precondition.** B1 requires that the reviewed repair (PR #771) "has been merged by the Owner". It has not been merged (main is still `93d599e`), so the repair is **BLOCKED on that merge**. No production write has been made.

## 3. Phase status (honest classification)

| Phase | Status |
|---|---|
| 01 Repository stabilization | Verified: main `93d599e`; #770 head `9d70c2f` (26/26 green), #771 head `9861e65` (25/25 green), #772 head `ee493da` (26/26 green); all draft, none merged. |
| 02 Production B2B repair | Script prepared and rehearsed; BLOCKED on Owner merge of #771, then fresh Neon snapshot and dry run. |
| 03 Pricing and entitlements | Pricing source updated (this branch: catalogue, seed, Stripe provisioning script, docs, tests). Trial correction implemented (a valid unexpired trial gets its own plan's entitlements; expired, missing, invalid or unapproved-plan trials fail closed). Capacity enforcement, locked-feature display and the Growth-level B2B gate NOT STARTED (capacity and B2B tables need migrations). |
| 04 Branded QR | First block implemented (#770). Universal QR, branch attribution, capacity enforcement NOT STARTED (need migrations). |
| 05 B2B commercial | Registered; NOT STARTED. |
| 06 Live Community | Registered; messaging guard implemented; rest NOT STARTED. |
| 07 Ratings and satisfaction | NOT STARTED. |
| 08 Remaining operational completion | NOT STARTED in this session. |
| 09 Integrated release readiness | NOT STARTED. |

## 4. Safety notes on the pricing change

- The billing service reconciles the in-code catalogue into `subscription_plans` when it runs. Merging and deploying this change will therefore update the plan rows to the new prices. Existing Stripe subscriptions keep their existing Stripe Price and recurring amount; they are not touched by code. Deployment still needs the Owner's gate.
- `scripts/provision-stripe-catalog.mjs` now targets catalogue version `tentaship-2026-12-v1` and the new amounts, so it would create NEW Prices and never edit old ones. It is dry-run by default and was NOT run.
- Existing subscribers, current provider prices and commitments have not been identified yet (needs read access to the billing database and Stripe). This is the "existing subscriber transition" preparation and remains open.
- Enterprise keeps a zero catalogue price but is not an approved entitlement plan, so it grants no access (pinned by a test).

## 5. Genuine remaining Owner decisions

- Confirm Starter $20 (not $30) and the 100-customer cap (not 150).
- Approve an annual price, or confirm no annual plans.
- Merge #771 so the production permission repair can proceed; then #770 and #772.
- Terms: review the B2B participation terms once drafted.
- Execution approvals still required (not granted by the directive): Stripe price creation, any subscriber transition, shared-database migrations, deployment, feature activation.
