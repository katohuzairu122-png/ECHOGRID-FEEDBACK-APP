# TCSA-09: commercial grants, campaign distribution governance and MEDIA-01 integration

Status words (strict): implemented, tested (disposable PostgreSQL 16 and unit suites). NOT CI verified, merged, deployed, activated or accepted. Migrations 0195 to 0201 are NOT applied to any shared database. Everything stays closed behind `TCSA_COMMERCIAL_ENABLED` and the new `TCSA_EXTENDED_AUDIENCES_ENABLED`; the public audience is not enabled by any control.

## 09A Owner-approved monthly allowances (`apps/api/src/entitlements/tcsa-grants.ts`)

| Capability | Starter | Growth | Business | Enterprise |
|---|---:|---:|---:|---|
| survey_publish | 3 | 15 | 50 | contractual |
| campaign_publish | 2 | 10 | 30 | contractual |
| campaign_trial (product trials) | 0 | 5 | 20 | contractual |
| referral_ticket | 0 | 5 | 20 | contractual |
| product_promotion | 0 | 10 | 30 | contractual |
| combined_campaign | 0 | 5 | 20 | contractual |
| usage_expansion | No | Yes | Yes | contractual |

- A zero allowance means the capability is absent from the plan. Enterprise has NO grant entry: "contractual" is never read as unlimited, so every capability is refused until an individual grant is added.
- `usage_expansion` is an eligibility flag only (never metered). No expansion price, pack or quantity is invented.
- Enforcement is the existing atomic metering (subscription row lock, idempotency key `pub:<publicationId>`, one usage event per publication), pinned by `tcsa-grants.test.ts` and the concurrency test in `tcsa-audiences.integration.test.ts`.
- Metering (TCSA-09L): `product_trial` publications consume `campaign_trial`; `referral` and `product_referral` consume `referral_ticket`; product promotions, combined and plain campaigns and surveys are unchanged (`capabilityOf` in `publication.ts`). Consequence of the Owner table: Starter cannot publish referral or trial campaigns.
- Subscription prices and credits are untouched. Earned tickets, memberships and redemption rights are not tied to the allowance (a downgrade only stops new publication and new claims, as before).

## 09B usage management

`GET /tcsa/usage` (survey:view) returns, for the business's current plan: allowance, consumed, remaining per capability, reset date (stored period end, else the next UTC month), upgrade eligibility, expansion eligibility and an Enterprise contractual marker. The Surveys and Campaigns page shows it (`UsagePanel`); an unreadable figure is "unavailable", never zero. No parallel billing system.

## 09C/D/F distribution and lifecycle (migration 0201)

| Audience | Rule |
|---|---|
| business, segment | live at publication, no platform approval |
| community | automated screening (MEDIA-01 policy): pass goes live; "needs review" goes to platform review; a correction failure is rejected |
| network | screening pass AND two distinct platform approvers (never the publisher) |
| public | refused (422 PUBLIC_AUDIENCE_DISABLED); also blocked by a database trigger |

- Lifecycle on the existing `tcsa_publications.status`: draft, pending_screening, pending_review, approved, active, suspended, expired, rejected, closed. Terms stay immutable; closed, rejected and expired never reopen; a suspended publication can only be closed; an active one never returns to review. Material change = a new publication (new quota unit).
- `tcsa_publication_reviews`: append-only screening and decision evidence (UPDATE, DELETE, TRUNCATE refused). One decision per reviewer, a reviewer can never be the publisher (trigger). A trigger refuses release to `active` of a community or network publication without the required screening and approvals.
- Platform review routes `/platform/tcsa-reviews/*` (queue, decision): generic 404 unless both controls are "true"; platform `admin` role plus `network:moderate`; support and billing hold neither. It confers no official publishing authority and does not touch the official publication tables or the owner-direct path.
- Reuses `CommunityScreeningService.activePolicy()` and `evaluateScreening`; no second engine, feed or publishing service.
- With the extended-audience control off, community and network stay `pending_review` with no release path (unchanged behaviour).

## 09E consent and discovery

`tcsa_discovery_preferences` (default OFF for both community and network). `GET /customer-tcsa/discovery` returns active offers only from businesses the customer has not joined, only for the audiences the customer chose, only with the extended control on. It is read-only: no claim, no message, no consent change. External promotional communication keeps its own explicit consent (`externalDeliveryAllowed`). Customers manage the preference on the Offers page.

## 09G/H unchanged and re-verified

Native product promotions still work with no Digital Commerce (`tcsa-product-promotions.integration.test.ts`). Merchant funds 100% of offers; Tentaship liability stays 0; no cash payout, cross-business redemption or duplicate redemption path was added.

## Deferred / not done (honest list)

1. (Delivered in TCSA-09K, see below.)
2. Browser acceptance tests (none run).
3. (Delivered in TCSA-09L.)
4. (Delivered in TCSA-09L: `sweepTcsaExpiry` runs on the existing 5-minute cron, a no-op unless `TCSA_COMMERCIAL_ENABLED` is "true"; no new cron registered.)
5. Claiming an offer from a business the customer has not joined (discovery is read-only by design until the Owner defines the join flow).
6. Consent basis for non-member audiences beyond the customer's own discovery choice (Owner decision).
7. Applying migration 0201 (and 0195 to 0200) to shared databases, deployment and activation: Owner only.

## TCSA-09K review screen

`/platform/network-moderation/campaigns` (link on the moderation page): the queue of community and network campaigns waiting for people, with screening result, approvals out of two, and approve or reject with a reason from the existing fixed list. Shown only to a non-impersonating platform administrator; the API re-checks role and `network:moderate` on every call and answers 404 while either control is off. Suspend is not exposed in the screen (API only). 16 strings in all 16 locales (the 12 drafts stay unreviewed). Not browser-tested.

## TCSA-10
Customer join and claim of discovered offers: see `TCSA_10_JOIN_AND_CLAIM.md`.
