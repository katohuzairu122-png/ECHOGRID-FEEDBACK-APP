# TCSA-01–08 — Consolidated implementation work order

Status: Proposed implementation specification; no runtime activation authorized.
Target: core Tentaship Loyalty (ECHOGRID-FEEDBACK-APP), not Digital Commerce.

## Execution
Read CLAUDE.md and existing source first. Reconcile concurrent PRs, especially NGMP work. Implement actual source, migrations and tests in one block; do not generate repeated design reports. Reuse existing entitlement gate, billing catalog, surveys, communications, promotions, community, identity, enrollment and wallet. Preserve approved prices, credits, permissions and existing functionality. No production deployment or billing activation.

## 01 — Commercial entitlements
Preserve Starter, Growth, Business and contractual Enterprise. Growth is proposed as the primary package with all survey/campaign templates, subject to owner approval. Starter limited access/trials; Business extends Growth with integrations; Enterprise metered contractual capacity. Do not invent prices, allowances or overage rates. Keep unapproved capabilities and limits fail-closed. Enforce server-side, not only UI. Free global customer accounts remain independent of paid merchant plans.

## 02 — Unified campaign pool
One reusable template registry and campaign lifecycle, not separate engines. Templates: survey completion, purchase feedback, market research, referral acquisition, community enrollment, repeat purchases, minimum spend, product launch at configured price, product trial, product validation with survey, product referral, and combined conditions. Merchant owner/manager configures eligible audience, products, prices, currency, quantities, dates, branches, activation, redemption and budget. Version published terms; no retroactive changes. Merchant-funded discounts only; no Tentaship reimbursement, cash withdrawal or guaranteed acquisition.

## 03 — Publishing hub
Within Surveys/service section, expose publish survey, publish campaign and combined publication. Reuse existing communication and feed infrastructure. Support business audience, Community, eligible network audience, public link/QR and permitted segments. Network campaign announcements available in-platform to business-only and global customers; external messaging respects consent, opt-outs and provider controls. Protect tenant data. Reward survey completion irrespective of sentiment. Prevent disclosure of individual feedback beyond authorized purpose.

## 04 — Global acquisition
Invite customers to global Community after business loyalty enrollment; merchant may disable cashier-led invitations but cannot block independent enrollment. Global account free without purchase. Existing identity reused when scanning business QR; membership/card created idempotently under merchant enrollment rules. Remote discovery and membership requests supported through existing directory where permitted. Rewards earned under merchant rules on verified purchases. Referral qualification requires genuinely new network identity, excluding existing business-only users, self-referrals, duplicate accounts and previously credited referrals. Single-level attribution only.

## 05 — Tickets
Merchant chooses referral ticket template, funds all discounts, configures quantity and value. Proposed default: two distinct verified new customers activate one ticket; maximum two outstanding claimed tickets per customer, configurable only within approved policy. New recruits earn no automatic reward; may claim available tickets themselves. States available, claimed, active, redeemed, expired, revoked. Atomic claim and redemption, unique referral attribution, tenant/branch restrictions, immutable terms, expiry release and auditable reversals. No double spend, negative inventory or cash payout. Redeem only at sponsoring merchant under configured purchase conditions. Existing earned rewards remain protected during plan changes.

## 06 — Product campaigns
Support direct promotional price and conditional ticket independently or combined. Validate product eligibility and verified purchase through existing loyalty or authorized commerce integration; no new commerce platform. Use integer minor units and currency metadata, quantity caps, idempotent transaction references and refund/reversal handling. No arbitrary client-reported purchases.

## 07 — Usage and billing
Reuse subscription catalog, entitlements and existing credits without changing their approved economics. Meter approved resource units idempotently by tenant and billing period. Separate entitlement, quota and merchant discount budget. No unapproved charges. Upgrade, downgrade and grace/suspension policy must preserve records and earned benefits; prevent new premium usage outside entitlement. Enterprise usage billing requires explicit contractual rates, caps and approval. No live billing changes.

## 08 — Acceptance
Test authorization, tenant isolation, consent, template entitlement, concurrency, duplicate referrals, ticket exhaustion, expiry, merchant-only redemption, purchase reversal, neutral survey incentives, currency precision, zero Tentaship reward liability, downgrade and payment failure. Run existing typecheck, unit/integration and relevant browser tests. Use existing CI federation if needed. Report actual results, commit/PR references, unresolved blockers and owner decisions in one concise completion report. Do not claim completion for unexecuted tests.

## Owner gates
New entitlement allocation, numeric limits, ticket defaults, pricing/overage, grace periods, public distribution policy and jurisdiction-specific promotion compliance require approval before activation. Preserve existing non-financial-benefit restrictions until explicit reconciliation authorizes merchant-funded discounts. No secrets or personal customer data in commits.
