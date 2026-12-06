# Tentaship Master Owner Directive (2026-12-05): authoritative register

Authority: Project Owner. This records the directive's rulings and the engineering status of each phase. It is a register, not a release. Nothing here is merged, deployed or activated.

## 1. Rulings recorded (consolidated, supersede earlier proposals)

| Ruling | Value |
|---|---|
| Monthly prices (integer cents) | Free 0; Starter 3000; Growth 6000; Business 9990; Enterprise contractual |
| Annual prices | None approved (stored as unset) |
| Starter capacity | 150 unique enrolled customers per business, across branches and programmes (Owner follow-up 2026-12-05: "Use 30 and 150") |
| Higher-plan capacity (prepare, do NOT enforce in production) | Growth 1,000; Business 5,000; Enterprise contractual |
| Capacity warnings | Directive gave 80/90/95/100 for a cap of 100. For a cap of 150 this is proposed as the same percentages (120/135/143/150); NOT yet confirmed by the Owner |
| B2B | Discoverability and basic discovery free; full commercial information and private commercial engagement require Growth or higher |
| Customer private messaging | Permanently prohibited (guard test COM-LIVE-22 in PR #772) |
| Amendments | AM-01..AM-07 approved (B2B media; pre-partnership inquiries; published commercial contact; S9-D11 entitlement; customer content classes; blocking/reporting; verified purchase reviews) |
| Community defaults | Customer discoverability hidden until opt-in; one-way follows; bio 160 characters; in-app sharing only |

## 2. Inconsistencies in the directive: RESOLVED by the Owner

1. **Starter price:** the directive said $20 in most places and $30 in D2. The Owner ruled **$30** (3000 cents).
2. **Starter capacity:** the directive said 100 in most places and 150 in D2. The Owner ruled **150**.
3. **Annual prices:** none approved; stored as unset.
4. **Production permission repair precondition.** B1 requires that the reviewed repair (PR #771) "has been merged by the Owner". It has not been merged (main is still `93d599e`), so the repair is **BLOCKED on that merge**. No production write has been made.

## 3. Phase status (honest classification)

| Phase | Status |
|---|---|
| 01 Repository stabilization | Verified: main `93d599e`; #770 head `9d70c2f` (26/26 green), #771 head `9861e65` (25/25 green), #772 head `ee493da` (26/26 green); all draft, none merged. |
| 02 Production B2B repair | Script prepared and rehearsed; BLOCKED on Owner merge of #771, then fresh Neon snapshot and dry run. |
| 03 Pricing and entitlements | Pricing source updated (this branch: catalogue, seed, Stripe provisioning script, docs, tests). Trial correction implemented (a valid unexpired trial gets its own plan's entitlements; expired, missing, invalid or unapproved-plan trials fail closed). Starter capacity (150 unique customers) IMPLEMENTED in the single enrolment path (`CustomerMembershipService.join`, used by every QR, invitation and cashier route) behind its own control `STARTER_CAPACITY_ENFORCEMENT_ENABLED` (default off, not set in any wrangler file). No migration needed: `business_customer_memberships` is already unique per (customer, business). `pending`, `active` and `suspended` hold a position; `left`, `business_exited`, `closed` free it. A per-business lock serialises concurrent joins (6 racers for 2 places: exactly 2 admitted; with the lock removed all racers were admitted, so the test detects the defect). Existing customers are never removed. Only Starter is enforced; Growth 1,000 and Business 5,000 are prepared but NOT enforced. Warning levels are computed (120/135/143/150) but the business-facing indicator and the locked-feature display are NOT STARTED. The Growth-level B2B gate is NOT STARTED (needs B2B tables and migrations). |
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

- Confirm the capacity warning thresholds for a cap of 150 (proposed 120/135/143/150, i.e. 80%/90%/95%/100%).
- Approve an annual price, or confirm no annual plans.
- Merge #771 so the production permission repair can proceed; then #770 and #772.
- Terms: review the B2B participation terms once drafted.
- Execution approvals still required (not granted by the directive): Stripe price creation, any subscriber transition, shared-database migrations, deployment, feature activation.

## 6. Session 2 progress (2026-12-05)

### Entitlement matrix (D2-D4) applied in `communications/approved-plans.ts`
| Plan | Gated capabilities |
|---|---|
| Free | none (feedback, community, data export, B2B discoverability and basic search are ungated) |
| Starter | loyalty_programmes, card_design |
| Growth | Starter + marketing_email, marketing_sms, marketing_whatsapp, automation_workflows, segments_rfm, analytics_advanced, **b2b_commercial** (new) |
| Business | Growth + integrations_centre, sandbox |
| Enterprise | contractual: not allocated, so refused until contract entitlements are supplied |

**Behaviour change to note before deployment (enforcement is already on in production):** marketing_email and segments_rfm previously belonged to Starter and now belong to Growth, following the directive's lists (Starter is not granted marketing communications or segmentation; Growth is). Production currently has two Starter trials; after deploy they lose those two capabilities. Starter's basic customer analytics, cashier operations and branded QR enrolment are not separately gated and are unchanged. **Owner: confirm marketing_email and segments_rfm move to Growth** (the directive does not list "marketing communications" under Starter, but its Starter exclusion list names marketing automation, advanced segmentation, advanced analytics, advanced integrations and sandbox only).

### Implemented
- ENT-UX-01: `GET /billing/entitlements` (billing:view, business-wide access) from the existing gate; web panel `PlanFeaturesPanel` on the billing page. States: available, locked_subscription (the only purchasable state), unavailable, control_inactive, provider_missing. Upgrade is offered only for a subscription lock. No price or payment detail is rendered. Missing user permission stays with role-based navigation (a user without billing:view does not receive the view).
- CAP-UX-01: `CustomerCapacityCard` (count, limit, remaining, percent, level, Growth upgrade recommendation from 90 percent, existing customers protected) on the billing page. Thresholds for 150: 120 / 135 / 143 / 150 (proposed, awaiting confirmation). Enforcement remains off by default.
- Capacity self-review: only `CustomerMembershipService.join` can create or reactivate a membership (repository `create`/`reactivate` have no other caller). Defect fixed: a suspended membership at full capacity was answered with a capacity error; the check now applies only to new memberships and returns from `left`.
- Tests: API 368 files / 5,398; web 252 files / 2,006; PostgreSQL integration (capacity 8/8, existing join and lifecycle suites 32/32).

### Not yet done in this session
Faint locked navigation items; dashboard-overview capacity widget; RBAC-FIX-02; ENT-B2B-01 data gating and free-preview allowlist; B2B terms; QR-UX-02/03; B2B catalogue; Community blocks (these need migrations and are written and tested locally only).

### RBAC-FIX-02 (prepared, NOT executed)
`RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql`: one transaction, idempotent, inserts only the catalog rows `profile:edit`, `profile:submit`, `network:post` and grants them to live system Owner and Admin roles of active businesses. Rehearsed on a local PostgreSQL 16 copy with Owner/Admin/Manager/Staff/Cashier, custom, same-named custom, deleted and suspended-business fixtures: first run +3 permissions and the expected grants (Owner and Admin of active businesses only), second run +0/+0, and a pre-seeded Manager grant makes the assertion roll the whole script back. Read-only production dry run (2026-12-05): 0 of the three catalog rows, 6 eligible roles, expected +3 permissions and +18 grants. Production execution requires: exact-head CI, Owner merge, identity check, fresh Neon snapshot, re-run of the dry run, then one transaction and recorded evidence.

### ENT-B2B-01 (implemented, behind the existing entitlement control)
`b2b/b2b-commercial-entitlement.ts` gates NEW commercial engagement only: sending and accepting a partnership request, sending a private message, creating a proposal, accepting a proposal. Growth or higher (`b2b_commercial`). Both parties must be entitled (a non-entitled counterparty gets a generic `B2B_COUNTERPARTY_NOT_ENTITLED`; the counterparty plan is never disclosed). Never gated: discoverability, basic directory search and profile preview, participation, terms, research, notifications, reading history, and every exit (reject, cancel, withdraw, decline, terminate), so a downgrade keeps historical conversations and never traps a business. A no-op while `ENTITLEMENT_ENFORCEMENT_ENABLED` is not exactly "true". Limits to note: proposal accept checks the caller only (the proposer was entitled when it created the proposal); the field-level free-preview allowlist for directory profiles (B2B-EXT-05A) is the next block. Tests: PostgreSQL integration 7/7, existing B2B suites 18/18.

### B2B-EXT-05A free-preview allowlist (implemented; stacked on #774)
`b2b/b2b-preview-allowlist.ts`: callers without `b2b_commercial` (while entitlement enforcement is on) receive only handle, display name, category, a summary capped at 200 characters, publication date, availability and coarse locations (kind, city, region, country). The full description, website, location labels, revision ids and any field added later are withheld, because the projection is an allowlist. Discoverability and basic search are never refused. Entitled callers, and every caller while enforcement is off, get the unchanged response. Adversarial unit tests (hostile keys, nulls, oversized summary, later-added fields) and an integration check of the access decision against the real plan matrix. The web network page already treats description and website as nullable.

## 7. P0 repairs registered (alongside CASHIER-REPAIR-01)
- CUSTOMER-CAMERA-REPAIR-01 and QR-SCAN-REPAIR-02: see `CUSTOMER_CAMERA_AND_QR_SCAN_REPAIR_2026-12-05.md`. Implemented locally; awaiting hosted CI, Owner merge, deployment and physical-device acceptance.


## Supplement: I18N-GLOBAL-01..20 (Owner-approved 2026-12-06)

The Owner approved implementation of the global language catalogue in four batches. Batch 1 centralizes and stabilizes existing availability (`en`, `es`, `fr`, `ar`); registering any other language does not activate it. The directive supersedes the earlier I18N-D01 roadmap names/codes where they differ. Release sequencing and outstanding gates are in [I18N-GLOBAL publication plan](I18N_GLOBAL_PUBLICATION_PLAN.md). No merge, deployment, shared migration, legal publication or additional language activation is authorized by this entry.
