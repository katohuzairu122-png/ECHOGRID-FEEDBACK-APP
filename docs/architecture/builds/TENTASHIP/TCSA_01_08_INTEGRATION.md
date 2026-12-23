# TCSA-01 to TCSA-08 — consolidated integration record

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted. Nothing here is deployed, activated or accepted. The supplied packages were treated as unvalidated source; the document named `TCSA-01-08-IMPLEMENTATION.md` in the directive is not in the repository or the packages.

## Reconciliation of the supplied packages with the repository

| Package | Supplied | Disposition |
|---|---|---|
| TCSA-01 commercial entitlements | `evaluateCommercial` over the existing `entitlement-gate` | Integrated (`entitlements/tcsa-commercial.ts`). Approved grants are an explicit EMPTY list (`entitlements/tcsa-grants.ts`): no price, allowance or limit has been approved, so every capability is refused until the Owner adds a grant. |
| TCSA-02 campaign pool | `policy.ts`, `template-registry.ts` | Integrated (`campaigns/tcsa/`); added `selectEvidence` (minimal evidence per activation). The older `source-increment_1` is identical to the policy file and is not imported twice. |
| TCSA-03 publishing hub | `publish` over a transaction port | Integrated with a Drizzle adapter (`tcsa.store.ts`) and routes. Business-member and own-segment audiences go `active`; community, network and public stay `pending_review` (MEDIA-01 two-approver path owns their release; no approval route exists here). |
| TCSA-04 global acquisition | `enroll`, `attributeReferral` | NOT imported: the repository already has the equivalent and stronger controls (`qualification/referral.service.ts`: one attribution per referred customer by database unique index, new-to-platform check, verification only under an approved rule version; QR enrolment and membership services). Evidence for referral tickets is read from those tables. |
| TCSA-05 ticket service | `TicketService` over a transaction port | Integrated with the Drizzle adapter, migration 0199 tables and routes. Added `consumeEvidence` so qualifying evidence is used once per publication (database unique). |
| TCSA-06 product promotions | `quoteProductOffer`, `applyProductOffer` (external-evidence quote, unwired) and the native path of TCSA-06-R01 | Superseded as a blocker by the Owner's TCSA-06-R01 correction: native product promotions run on the campaign and ticket foundation with MERCHANT_ATTESTED sales, with no Digital Commerce dependency. The pure external-evidence module stays unwired for a later POS or commerce verification source. |
| TCSA-07 usage billing | `consumeUsage`, `quoteUsage`, `transitionPolicy` | `consumeUsage` integrated (subscription row lock, unique idempotency key, per-period count, composed in the publication transaction). `quoteUsage` is a quote only and charges nothing; no rate is approved. Stripe is untouched. |
| TCSA-08 regression tests | cross-module policy test | Integrated, plus database integration, boundary and adapter tests. |

## Controls and authority

- Control `TCSA_COMMERCIAL_ENABLED` (own switch, default off, generic 404 before authentication, registered in the control registry). Migration 0199 is applied to no shared database.
- Staff routes `/tcsa/*`: business-wide access only; publish needs `survey:manage`, redeem needs `loyalty:serve`. Cashier tokens are refused (they are on no allow-list); cashier responsibilities are unchanged. Customer routes `/customer-tcsa/*`: customer session, customer id from the session only.
- The client never supplies the merchant, funding or campaign id. `funding` is always `merchant` and `tentashipLiabilityMinor` is always 0.
- Entitlement is checked at publication (usage metered in the same transaction) and again at claim and in the customer read model; a lapse or downgrade stops new claims, and earned tickets and records are kept.
- Redemption records a discount against a cashier-recorded purchase; it writes no loyalty balance or ledger row.

## Open Owner decisions and blockers

1. Commercial grants: which plans receive which capabilities and what numeric limits (Growth is the proposed primary package; nothing is approved).
2. Enterprise usage-based rates (`quoteUsage` needs an approved contract rate).
3. Cashier-surface redemption: this block redeems only through the business-wide staff route; a cashier route changes cashier scope and needs an explicit decision.
4. Release path for community, network and public audiences (MEDIA-01 review).
5. Segment-audience delivery to customers (read model currently lists the member audience only).
6. A verified purchase-line source (TCSA-06) and a community-participation evidence source.
7. Screens (TCSA-UI-01, implemented, English only): business `/dashboard/surveys/campaigns` (list and publish a member campaign; templates limited to those whose rules can be evidenced: referral, survey, purchase) and customer `/loyalty/dashboard/offers` (offers, claim, tickets, activate). Both show "not available yet" while `TCSA_COMMERCIAL_ENABLED` is off (generic 404). Deliberately NOT linked from any navigation until the Owner activates the control, so no navigation changes or duplicate destinations. Machine drafts for the 12 locales are NOT produced (AI_TRANSLATED review is separate). Cashier redemption, product promotions and non-member audiences remain unbuilt.
8. Migration numbering: 0199 is used here; the kiosk window index prepared as 0199 on the merged NGMP-09 branch never reached `main` and must be renumbered when it is re-submitted.


## TCSA-OPS-02 (Owner directive 2026-12-23: cashier redemption, product promotions, non-member audiences, navigation links)

Status words: implemented and tested locally; not CI verified, merged, deployed, activated or accepted.

| Item | Result |
|---|---|
| Cashier redemption | API implemented. `POST /loyalty/actions/customer-tickets` and `POST /loyalty/actions/redeem-ticket` are on the cashier allow-list (now fifteen exact routes). `loyalty:serve`; flag-gated (generic 404 while `TCSA_COMMERCIAL_ENABLED` is off); the customer comes from the signed lookup token, the branch from the cashier session; ticket and purchase must both belong to the identified customer, the purchase to the cashier's branch; the same locked `redeem()` as the staff route (merchant funded, no points or ledger movement, one purchase funds one redemption). Cashier UI in the counter workflow is NOT built (the cashier surface and its 15-language strings are a separate, Owner-reviewed change). |
| Product promotions | Built natively by TCSA-06-R01 (below). The former Digital Commerce dependency is REMOVED from this register; automated purchase-line evidence stays an optional later integration. |
| Non-member audiences | Own-segment audience delivered: visible and claimable only by CURRENT members of that business's own active segment (evaluated at read and claim time); nothing about the segment is returned. Community, network and public audiences stay `pending_review`: they need the MEDIA-01 release/approval route, which is an open Owner decision. |
| Navigation links | Implemented. The business link appears in the existing Surveys secondary navigation and the customer link in the existing customer menu, only while the web server's `TCSA_COMMERCIAL_ENABLED` is exactly `true`. Presentation only; every route stays fail-closed on its own. |

### TCSA-OPS-03 (Owner directive 2026-12-23: cashier counter UI)

Status words: implemented and tested locally; not CI verified, merged, deployed, activated or accepted.

- The Serve Customers workspace (shared by the staff screen and the Cashier app) shows a "Campaign tickets" panel for a customer identified by phone or kiosk check-in, only AFTER the purchase is recorded. It lists that customer's active tickets valid at the cashier's branch; "Apply to this purchase" calls `POST /loyalty/actions/redeem-ticket` with the purchase request key the app already holds (resolved server-side inside the business for that customer only). The API result (discount, payable) is shown as returned. Applying a ticket never changes points; the business funds it.
- With `TCSA_COMMERCIAL_ENABLED` off, or no active ticket, the panel renders nothing and the counter looks exactly as before. A failed check is stated, never hidden as "no tickets".
- Limitation: customers identified by QR scan have no lookup token, so the panel is not shown for them; the cashier can identify the same customer by phone. The lookup token lasts two minutes, so a late tap reports that the ticket could not be applied and the cashier identifies again. Both are recorded for an Owner decision.
- Strings: `loyalty.staff.serve.tickets.*` in en, es, fr, ar and the 12 AI_TRANSLATED drafts (still unreviewed).

### TCSA-06-R01 Native Loyalty Product Promotions (Owner decision: Digital Commerce is not a mandatory dependency)

Status words: implemented and tested locally on a disposable PostgreSQL 16; not CI verified, merged, deployed, activated or accepted. Migration 0200 is NOT applied to any shared database.

- **Configuration (owner, `survey:manage`)**: template `product_promotion` on the existing publication path. The product (name, optional reference, description, https image link, normal price, promotional price, per-customer units) lives inside the immutable campaign terms; quantity = available promotional units; branches, window, optional survey and referral conditions reuse the existing rules. The server derives the discount (`normal - promo`), the purchase rule and the product id; no catalogue or inventory system exists. Capability `product_promotion` is metered per plan like the other commercial capabilities (grants still empty until the Owner approves them).
- **Customer**: discovery and claim reuse `/customer-tcsa/*`; the offers screen shows the product and prices.
- **Cashier (`loyalty:serve`, lookup-token bound, branch from the session)**: `POST /loyalty/actions/customer-product-offers` and `POST /loyalty/actions/confirm-product-sale` (both on the exact cashier allow-list, now seventeen routes). The cashier sends the ticket, the units and the promotional price shown; the server rejects any price other than the campaign's and decides window, branch, per-customer and overall allocation (under the publication row lock), conditions and replay (idempotency key). Evidence class is stored and returned as `MERCHANT_ATTESTED`; the columns also allow `POS_VERIFIED` and `COMMERCE_VERIFIED` for a future verified source, which nothing writes today.
- **Persistence**: `tcsa_product_sales`, append-only ledger (sale and mirrored reversal rows), tenant triggers (branch, ticket, publication, customer), TRUNCATE denied, customer-data inventory entry, Gate 2 and runtime-role manifest entries. Business funds 100% of the discount; `tentashipLiabilityMinor` is 0. Loyalty points, purchases and earned rewards are never touched.
- **Corrections**: `POST /tcsa/product-sales/:id/reverse` (business-wide `loyalty:serve`, reason required, one reversal per sale) returns the units to the allocation; the ticket stays redeemed (a ticket never reopens).
- **Limits**: QR-scan customers have no lookup token (identify by phone or kiosk check-in); cashier attestation is the weakest evidence class and is labelled so; non-member, community, network and public audiences still need the MEDIA-01 release route (Owner decision).
