# D12-MASTER-R02: consolidated loyalty architecture completion

Status words are strict: implemented, tested (local), CI verified, merged, deployed, activated, accepted. This record states only what was run.

## Scope and blocks

| Block | Delivered | Status |
|---|---|---|
| R02A PROF-01 business colours | `business_appearance` primary/secondary/accent (hex CHECK), PUT contrast validation on the resulting set (text 4.5:1, accent 3:1), settings card with live preview, Starter identity inherits and can override ("Use my business colours") | implemented, tested locally |
| R02B transitions | RECONCILED (2026-12-28): the single transition engine is the one from PR 1077, `POST /loyalty/programmes/:id/transition/preview` and `/transition` (one transaction under the business lock, impact digest, explicit acknowledgement, idempotency key, full rollback). The parallel `LoyaltyTransitionService` from PR 1078, its `/loyalty-transitions` routes and `LOYALTY_TRANSITIONS_ENABLED` were removed; the empty `loyalty_transition_runs` table created by 0213 is dropped by migration 0214 (file only until applied) | implemented, tested locally |
| R02C referral | invitation codes, attribution refusals (self, same phone/email, non-member referrer, existing member, double use, cap), qualification on a confirmed purchase, reward once via a row-locked state transition | implemented, tested locally |
| R02D cashback | merchant-funded NON-WITHDRAWABLE store credit; append-only ledger (DB trigger), per-customer lock, no overdraw, one reversal per entry, liability read | implemented, tested locally |
| R02E subscription | plans, lifecycle state machine, entitlement, expiry, cancel at period end; `PaymentAdapter` interface with a synthetic adapter ONLY | implemented, tested locally |
| R02F coalition | Owner-led governance, invited business's own Owner consent, shares totalling 100%, immutable liability allocation (largest remainder); cross-business redemption/settlement have no code path (`COALITION_REDEMPTION_DISABLED`) | implemented, tested locally |
| R02G i18n/a11y | nine governed strings (EN/AR/ES/FR + 12 AI_TRANSLATED drafts, unreviewed), pins and counts renewed; Arabic RTL and 320/390/768 px browser pass | implemented, tested locally |
| R02H acceptance | see "Evidence" | partially complete (WebKit inconclusive, hosted CI pending) |

## Controls (each independent, exact "true"; set in wrangler.toml by the Owner's 2026-12-28 instruction, takes effect on deploy)

`REFERRAL_LOYALTY_ENABLED`, `CASHBACK_LOYALTY_ENABLED`, `SUBSCRIPTION_LOYALTY_ENABLED`, `COALITION_LOYALTY_ENABLED`. The transition runtime has no control of its own (it is Owner-only and part of the ordinary loyalty routes). Each path answers a generic 404 before authentication unless its own control is on. A family additionally stays `draft` until the Owner activates it with the exact acceptance `tentaship-restricted-family-merchant-funded-v1` (merchants fund 100% of rewards; no platform funding).

## Database

Migration `0213_loyalty_family_runtime` (file only; NOT applied to shared staging or production): eight tables (a ninth, `loyalty_transition_runs`, is dropped by 0214), three `business_appearance` columns, immutability triggers on the cashback ledger and the coalition liability entries, runtime-role manifest rows (ledgers get INSERT/SELECT only). A defect found in rehearsal (a foreign key created before its target unique index) was corrected in the file.

## Boundaries preserved

No money moves: cashback is store credit the merchant honours at its own till; subscription charges go through the synthetic adapter only; coalition allocation is a record, not a settlement. Merchant loyalty points stay separate from Community Points. Single active programme stays; transitions never convert or cancel balances. Tenant isolation is by `business_id` on every query. Owner-only steps are re-checked against the database in the services. MFA: this area has no dedicated MFA middleware, so no MFA claim is made.

## Genuine Owner gates (not bypassed)

Applying migrations 0209-0213 to shared databases; enabling any control; a real payment provider and its adapter; cashback funds movement/payout policy; coalition cross-business redemption and settlement rules; referral caps and wording approvals; merge and deployment.

## Evidence (local, this branch)

API unit suite, integration `loyalty-families` (13) and regression `starter-loyalty` (14) on PostgreSQL 16 with migrations 0001-0213, web unit and i18n suites, W4 browser `business-colours` (EN and AR, 320/390/768) in Chromium and Firefox, `starter-loyalty` regression in both. WebKit was attempted and did not complete in this container (inconclusive, not a pass).

## D12-TRANSITION-RECONCILIATION-R01 addendum

The four family controls are no longer set in `apps/api/wrangler.toml`; each family stays dark until the Owner decides the open financial gates (cashback payout policy, coalition settlement and redemption rules, referral caps and legal wording, subscription payment provider). The approved funding wording is code-owned and checked by version; `apps/web/src/i18n/financial-wording-integrity.test.ts` proves no (approved or draft) message catalogue carries or can override it.
