# D12-MASTER-R01: branding, persistence, transitions, combinations and the four gated families

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted. Nothing here is merged, deployed, activated or accepted.

## B. Business branding (implemented, tested locally)

- Storage: `loyalty_starter_drafts` (migration 0212, FILE ONLY, not applied) remembers the exact unfinished stage and the programme identity choices (programme name, three colours, optional logo asset id). No rule, balance or money field. Tenant tie by composite foreign key to `loyalty_programs (id, business_id)`; one open set-up per business (partial unique index). Runtime-role manifest row added (INSERT, SELECT, UPDATE).
- The identity is also written to the EXISTING card-design draft (`loyalty_card_designs`, CCP-04) when `CARD_DESIGNS_ENABLED` is on and published only after the programme is active. With the control off the choices are remembered only (`identity: selections_only`).
- Logo upload reuses the existing business-asset service (`/business-assets`, kind `card_logo`: type allow-list, size limit, metadata stripping, R2 `ASSET_BUCKET`). No new media system. Upload stays behind the existing asset control; when it is off or the bucket is not provisioned the screen says upload is not available and the card keeps the neutral store mark. R2 provisioning is NOT performed here (infrastructure approval).
- Default programme name: "<Business> Rewards" (`defaultProgrammeName`, 40-character card-design limit).
- Colours: seven preset palettes plus three custom colours (main, text, accent). Contrast is enforced in the shared identity schema (text 4.5:1, accent 3:1, same rule as the card-design module; a test pins the two implementations together).
- Live preview: `BrandedProgrammeCard` (logo or neutral mark, business, programme name, SAMPLE balance and progress, "Powered by Tentaship"), labelled as an example. Per-business independence: every read and write is scoped by the verified business id; a logo asset must belong to the business and be `ready` (card-design publish gate).
- NOT done: extending PROF-01 `business_appearance` with business-level primary/secondary/accent (a second migration; deferred, the programme-level identity covers the directive's customer-facing need). Recorded as a follow-up.

## C/D. Windows and persistence (implemented, tested locally)

- Sequence in one window per decision (centred dialog on desktop, bottom sheet on phones): choose programme, customize decision, earning, reward, identity, costs, preview, acceptance and activation.
- "Save and continue later" is available at every configuration stage (saves the inactive draft with the exact stage). It needs the earning and reward answers to be valid first (a reward has no default name); the first window ("Customize your programme?") only leads back to the programme screen.
- Resume: `GET /loyalty/starter/draft` returns the open set-up; the screen reopens at the saved stage. A save without ids resumes the open set-up, so a duplicate draft is never created. Unfinished-work reminders reuse the existing engine (the draft is still an LP-03 draft programme, counted and snoozable). Activation still needs the exact cost acceptance and the Owner.

## E. Transitions (rules implemented as pure assessment; no execution)

`assessTransition` (shared-types) encodes the nine-step lifecycle, what is preserved (balances, earned rewards, obligations, history) and what is prohibited (erasing balances, cancelling earned rewards, silent conversion, duplicate issuance, displacing through the ordinary Starter endpoint). Obligations across families are blocked until a conversion policy is separately authorised. The Starter endpoint keeps refusing to displace an active programme (`STARTER_PROGRAMME_ALREADY_ACTIVE`). An executing transition service needs Owner decisions (balance policy, notices) and is not built.

## F. Combinations

`assessCombination`: one active programme stays; one reward per redemption; duplicate issuance refused. The safeguard is documented, not removed.

## G. Gated families (architecture only; no runtime, no money movement)

| Family | Design | Gate |
|---|---|---|
| Referral | Merchant-funded coupon issued after a verified qualifying event; campaign-pool and community eligibility policies; per-referrer and per-business caps; qualification verified server-side (no self-referral, distinct verified customers); liability limit stated and accepted by the merchant. No Tentaship-funded reward. | `NO_RUNTIME`: needs its own migration, fraud rules and Owner approval of caps |
| Cashback | Non-withdrawable store credit owned by the merchant, redeemable only at the issuing business, separate ledger from points and Community Points; merchant funds 100%. | `NEEDS_OWNER_DECISION` |
| Subscription | Recurring membership as an entitlement (benefit window and renewal state), no billing. Billing needs verified payment infrastructure and authorisation. | `NEEDS_PAYMENT_INFRASTRUCTURE` |
| Coalition | Participation agreement, liability allocation per member, redemption and settlement records. Cross-business redemption and settlement stay disabled. | `NEEDS_OWNER_DECISION` |

The chooser shows these four as disabled with their reason. Enabling any of them is an Owner and payment/legal decision.

## Owner gates

Apply migrations 0209, 0210, 0211, 0212 with the runtime-role grants through the governed workflows; R2 provisioning for logo storage; merge, deploy and activation; legal review (D6, D13); native translation review; hosted WebKit/macOS run; Owner conversion and referral decisions.

## D12 safety continuation — atomic draft/activation hardening (2026-12-27)
The existing migration 0212 open-draft record is the authoritative programme/reward pair. Under the existing programme advisory lock, save/activate now wraps programme, reward, identity and draft-state writes in one transaction; nested services share the handle. Inactive reward is inserted directly (no transient active reward); explicit IDs must match the server-owned open draft, and an unavailable/mismatched reward fails closed rather than re-pairing. No inferred legacy pairs. The ordinary programme activation path refuses first activation of an open Starter draft; only the internal exact-acceptance path may complete it and refuses switching under the same lock. Later ordinary lifecycle operations for completed setups are preserved. Cost consent resets when navigating back or the reviewed configuration changes, including async logo changes; error states retain acknowledged pair IDs. Existing pre-0212 unbound drafts, if any, need separate reconciliation rather than treating guessed associations as valid. The optional cost estimate is not currently persisted in the 0212 record; on reload it must be re-entered before relying on the estimate.
Regenerated provision/verify SQL from the reviewed runtime-role manifest (only INSERT, SELECT, UPDATE for loyalty_starter_drafts; drift guard retained). Local generation and syntax checks, targeted mocked action validation; actual PostgreSQL concurrency, browser, typecheck and CI acceptance required. No migration applied or feature activated. New tests target same-tenant mismatched reward, direct activation bypass, rollback, concurrent saves/activation, and stale consent.
