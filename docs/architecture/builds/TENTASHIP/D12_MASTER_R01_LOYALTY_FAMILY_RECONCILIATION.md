# D12-MASTER-R01 loyalty family reconciliation (M01-M05, first slice)

Purpose: classify the existing loyalty runtime into the Owner-approved eight families without renumbering or deleting anything. Code: `packages/shared-types/src/loyalty-families.ts` (a classification layer; availability is derived, never asserted). Starter Loyalty is the default configuration template of Points, not a ninth family.

## M01 audit findings (verified in the repository)
- Programme runtime: LP-01..LP-08 (`loyalty-programs.ts`). LP-01..LP-07 available; LP-08 gated `NEEDS_ITEM_LEVEL_EVIDENCE` (no verified purchase-line source).
- Single active programme per business is enforced by `LoyaltyProgramService.activate` (a controlled switch with confirmation); D12 does not relax it.
- Tiers exist as a separate module (`loyalty_tiers`, `/dashboard/loyalty/tiers`), not as an LP type.
- No runtime exists for cashback, subscription, referral programmes or coalition (referral appears only in governance/fraud signals).
- Business appearance (PROF-01, `business_appearance`): a logo PRESET key and a brand-colour KEY from built-in catalogues. There is NO uploaded logo and no programme-specific branding storage.
- Unfinished loyalty drafts already feed the Overview "Unfinished work" list with dismiss and snooze (`guided_task_reminder_states`, expiry 30 days).

## Reconciliation matrix
| Existing functionality | Approved family | Reusable services | Required change | Validation |
|---|---|---|---|---|
| LP-01 stamp card (Buy X get Y) | Frequency | programme + reward services | classification only | `loyalty-families.test.ts` |
| LP-05 streaks | Frequency (visit-based) | same | classification only | same |
| LP-08 product-specific | Frequency (gated) | none | blocked: verified purchase-line source | gate shown, never enabled |
| LP-02 fixed points | Points | same | classification only | same |
| LP-03 spend and earn | Points (Starter template) | `StarterLoyaltyService` (D12) | none | D12 tests |
| LP-06 off-peak | Points (earning condition) | same | classification only | same |
| loyalty tiers | Tiered | tiers module | link only | family test |
| LP-04 milestones, LP-07 missions | Achievement | same | classification only | same |
| none | Cashback | none | BLOCKED: Owner (financial architecture, store credit) | gate shown |
| none | Subscription | none | BLOCKED: payment, billing and entitlement infrastructure | gate shown |
| none | Referral | none | BLOCKED: no runtime (approved coupon and campaign-pool policies to be reused when built) | gate shown |
| none | Coalition | none | BLOCKED: Owner (agreements, liability, settlement) | gate shown |

Reward types (free item, discount, voucher), stamp progress and eligibility rules are not families.

See `D12_MASTER_R01_TRANSITIONS_AND_FAMILIES.md` for the identity, persistence, transition, combination and gated-family records of the continuation.
