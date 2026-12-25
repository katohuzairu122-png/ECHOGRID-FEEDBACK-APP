# GCLAP-01E: customer notification preferences (design for Owner approval)

Status: Owner approved the design with the recommendations for D1-D5 (instruction "Proceed with E1 using recommendations", 2026-12-25). Block E1 (schema, migration 0208, policy helper, inventory entry) is implemented and tested locally on a disposable database; it is not merged, not applied to staging or production, and changes no behaviour (no dispatch path calls the policy yet). E2 to E5 are not started. Roadmap reference: GCLAP-01 page 06.

## 1. Finding

The platform has no customer-level store for the ten optional categories. Existing stores answer different questions:

| Store | Scope | Default | Used by |
|---|---|---|---|
| `notification_preferences` (customer_id, event_type, channel) | one business, event, channel | no row = ON | business transactional notices (`NotificationService.notify`) |
| `consent_grants` (purpose `marketing`, scope = channel) | one business, one channel | no grant = no send | business campaigns (`CommunicationService`, decided at delivery) |
| `community_notification_preferences` (customer_id, kind) | Community kind | no row = ON, `moderation_outcome` locked | Community notifications |
| `tcsa_discovery_preferences` | Shuffle discovery only | n/a | shuffle discovery |

None of them is a global, default-off, per-category switch. The PDF's rules ("optional categories default off", "enable or disable all", "enforce at dispatch", "preserve business and channel-specific consent") therefore need one new store plus one enforcement point.

## 2. Principles

1. Two layers, both must allow a send: the customer's global category switch (new) AND the existing per-business consent or preference (unchanged). The new layer can only restrict; it never grants a business consent.
2. Required notifications are code constants (security alerts, account access requests, transaction confirmations, essential service notices). They have no rows, no toggle and are never gated by the new store. A test asserts this.
3. Absence of a row means OFF for optional categories.
4. The customer edits only their own row set. No operator or business can write it.
5. Enforcement happens at delivery time, from current facts, the same pattern as `CommunicationService`.

## 3. Data model (migration, next free number after 0207; additive only)

`customer_notification_categories`
- `customer_id uuid not null references customers(id) on delete cascade`
- `category text not null` with a CHECK on the ten keys: `tentaship_announcements`, `advertisements`, `business_campaigns`, `business_promotions`, `surveys`, `shuffle`, `drops`, `badges`, `reward_reminders`, `community_activity`
- `enabled boolean not null`
- `updated_at timestamptz not null default now()`
- primary key (`customer_id`, `category`)

Category keys are neutral. The labels come from the locale files, so the approved Tentaship naming stays a copy decision (see decision D4).

Audit: every change writes the existing audit log entry (actor = the customer, category, old and new value). No new audit table. Cascade delete aligns with the existing customer deletion flow, and the row set must be added to `customer-data-inventory.ts` (export and erasure).

Migration safety: no backfill (empty table means default off), idempotent `IF NOT EXISTS`, runtime-role grants per `docs/MIGRATION-GOVERNANCE.md`, rollback = drop the table (nothing else depends on it). Local and disposable-database proof first; staging then production run only through the governed workflows with your approval.

## 4. API (customer-authenticated, own data only)

- `GET /loyalty/me/notification-categories` returns required (locked) and optional categories with the effective value.
- `PUT /loyalty/me/notification-categories` body `{ categories: { <key>: boolean } }`, zod-validated, unknown keys rejected, required categories not accepted.
- `POST /loyalty/me/notification-categories/enable-all` and `/disable-all` (one transaction, one audit entry per changed category).
- Rate limited like the other customer self-service routes. "Manage individual businesses" reuses the existing `/loyalty/me/notification-preferences/:businessId` and communication consent routes; only a membership list screen is new.

## 5. Enforcement points (single helper, `NotificationCategoryPolicy.allows(customerId, category)`)

| Category | Dispatch point | Note |
|---|---|---|
| business campaigns, advertisements, business promotions | `CommunicationService` delivery decision, after business consent and suppression | the new check can only add a "blocked: category off" reason |
| surveys | survey invitation delivery | same pattern |
| reward reminders | reward notification delivery | see D1: the transaction record is kept |
| community activity | `community-notifications.service` before insert and before outbound delivery | per-kind preferences stay as finer control; `moderation_outcome` stays locked |
| Tentaship announcements | official network publication fan-out | public notices stay in Community regardless |
| shuffle, drops, badges | accepted and stored now; no sender exists while `TENTASHIP_SHUFFLE_ENABLED`, `TENTASHIP_DROPS_ENABLED`, `TENTASHIP_BADGES_ENABLED` are off | enforcement is wired when each feature gets a sender, never activated here |

Each delivery path gets a test that an OFF category blocks the send and an ON category with no business consent still blocks it.

## 6. Delivery plan (one authorized block at a time)

- E1: schema, migration, repository, policy helper, inventory entry. No behaviour change. Needs migration approval.
- E2: API routes, authorization matrix rows, tests.
- E3: enforcement, one dispatch point per commit, with tests.
- E4: UI (notification screen, Enable all, businesses list) with the governed locale release (new English strings renew the draft-locale pins).
- E5: screenshot comparison with the PDF at 320/375/768/1920 px, light, dark, RTL; staging acceptance.

## 7. Owner decisions needed

- D1. Existing customers currently receive Community and reward alerts by default. Default OFF would silence them. Recommendation: gate outbound delivery (email, SMS, push) and unsolicited feed items by the category, keep transaction-linked records (reward earned, redemption) in the inbox, and show a one-time in-app prompt so customers can opt in. The alternative is a one-time backfill that keeps today's behaviour, which contradicts "default off".
- D2. Wording for the Advertisements, Business campaigns and Business promotions switches is consent copy. I will not write legal wording; approve or supply it.
- D3. Scope is customer accounts only. Non-member and invited recipients keep their existing consent basis (not governed by this store).
- D4. The PDF says Tentashuffle, Tentadrops and Tentaward. Approved names are Tentaship Shuffle, Tentaship Drops and Tentaship Badges; "Tentaward" is not an approved name. Recommendation: use the approved names and map the third switch to Badges.
- D5. Approve the migration plan in section 3 (a shared-database change).
