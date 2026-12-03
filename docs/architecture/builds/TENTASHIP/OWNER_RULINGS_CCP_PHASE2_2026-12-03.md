# CCP Owner Rulings Phase II (2026-12-03)

Purpose: record Phase II rulings OD-08..OD-19 and the evidence for each. Status words: IMPLEMENTED, LOCALLY VERIFIED, HOSTED CI VERIFIED, MERGED, DEPLOYED, ACTIVATED. Nothing here activates a feature flag, changes a price or touches production.

## OD-08: 80% single-contributor dominance threshold (IMPLEMENTED, LOCALLY VERIFIED)
- Rule: a cell is suppressed when one contributor supplies **80% or more** of its money. Only strictly lower shares publish.
- Change: `publishable()` in `apps/api/src/analytics-aggregate/privacy-aggregate.ts` now tests `top * 100 < total * 80` (was `<=`, which published at exactly 80%). `MAX_TOP_CONTRIBUTOR_SHARE_PERCENT` stays 80.
- Preserved unchanged: minimum cell sizes 5 internal / 10 cross-business research / 20 public, complementary suppression (suppressed cells fold into `other`, which must itself pass; otherwise the result is withheld) and differencing protection.
- Tests: `privacy-policy.test.ts` now asserts exactly 80% is suppressed, 79.999% publishes, 80.001% is suppressed. `vitest run src/analytics-aggregate`: 42 passed.

## OD-15: rollback / forward-recovery evidence for migrations 0110-0121 (IMPLEMENTED, LOCALLY VERIFIED)
Evidence files: `docs/architecture/builds/TENTASHIP/rollback/0110_rollback.sql` .. `0121_rollback.sql` (one per migration, same style as 0122+). Each runs in one transaction, refuses with an explicit error when it would delete evidence rows, and is NOT executed against any shared database.

| Migration | Classification | Recovery |
|---|---|---|
| 0110 partnership tables | additive, data-bearing | refuse if rows exist; drop 4 tables in FK order |
| 0111 messaging/proposals/moderation/notifications | additive, data-bearing (append-only evidence) | refuse if rows exist; drop 8 tables, 8 triggers on 0110 tables, 7 functions |
| 0112 participation events + withdrawal | additive + replaced function | refuse if events or withdrawn rows exist; restore the 0081 guard function; restore the 2-value status CHECK |
| 0113 composite participation FK | constraint swap, reversible | restore single-column FK; drop unique index |
| 0114 admin partnership moderation | additive columns + constraint swap | refuse if admin-attributed rows exist; drop columns/constraints; restore 0111 constraints (the `actor_role` backfill is derived data) |
| 0115 composite moderation FK | constraint swap, reversible | restore 0114 FK; drop unique index |
| 0116 research invitation preference | additive, data-bearing | refuse if rows exist; drop 2 tables |
| 0117 partner-marketing consent | additive, data-bearing | refuse if rows exist; drop 2 tables, index, function |
| 0118 terms lifecycle/acceptance | additive + replaced function, data-bearing | refuse if receipts, events, documents, linked participations or `terms_reaccepted` events exist; restore the 0112 guard function and event CHECK |
| 0119 research requests/responses | additive, data-bearing | refuse if rows exist; drop 3 tables, 3 functions |
| 0120 single report per survey version | index only, reversible | drop unique index |
| 0121 email verification tokens | additive, data-bearing | refuse if rows exist; drop table |

No operation is irreversible without the refusal guard: once evidence rows exist the only recovery is the restore point (forward recovery), and the files say so.

Verification (disposable local PostgreSQL 16 only):
- `node tools/rollback-rehearsal.mjs <local admin url>` applies the journal to 0109 in one scratch database and to 0121 in another, runs the rollbacks 0121 -> 0110, and compares `pg_dump --schema-only`. Result: **SCHEMA IDENTICAL**. The tool refuses non-local hosts and drops both databases.
- The first run of this drill found three defects in the draft evidence (two missing triggers and a missing function in 0111, a quoting error in 0112); they were fixed and the drill re-run clean. That is the reason the schema comparison exists.
- Guard behaviour checked on real rows for 0121 and 0116: rollback refused, objects untouched, then succeeded once rows were removed.
- `tools/staging-release-preflight.mjs` now reports no rollback gap; its test asserts an empty gap list.

## OD-09: commercial architecture reconciliation and unit economics (ANALYSIS ONLY, nothing activated)
Reconciled sources: `billing/subscription-catalog.ts` (APPROVED_SUBSCRIPTION_CATALOG), `entitlements/entitlement-gate.ts`, `communications/approved-plans.ts`, `docs/architecture/builds/SPLIT-08/PC_ECON2_PROGRESSIVE_EARNING_30_PERCENT_FREEZE.md`.
- **Preserved, unchanged**: Starter 900 cents/month (9000/year), Growth 2900 (29000). Whole-credit discounts remain as frozen in PC-ECON/2 (Starter 2, Growth 8, Business 17 units, 100 cents per unit, at most 30% of the invoice); those tables are illustrative and do not authorize redemption. No price, credit or limit was edited.
- **Three layers exist and do not conflict**: (1) the plan catalogue (price, branches, users, `monthlyResponses`, AI summaries, branding); (2) capability gating by plan id (`approved-plans.ts`: Starter = loyalty, card design, email, RFM segments; Growth adds SMS, WhatsApp, automation, integrations, advanced analytics); (3) numeric limits (`branches`, `cashiers`, `messages_per_month`, `automations_active`), which are **absent for every plan and fail closed**. `ENTITLEMENT_ENFORCEMENT_ENABLED` stays off.
- **Finding to confirm**: the catalogue holds numeric `maxBranches`, `maxUsers` and `monthlyResponses` for all plans, while `approved-plans.ts` deliberately holds no numeric limits. They are different mechanisms (catalogue seeds billing display; the gate reads limits). The Owner should confirm that catalogue numbers are display/seed values and not enforcement limits before any enforcement is switched on.

Unit economics (per paying account per month, USD; arithmetic only, inputs stated):
| Plan | Price | Card fee (assumed 2.9% + 0.30, the standard published US rate; verify against the account's actual rate) | Net after card fee |
|---|---|---|---|
| Starter | 9.00 | 0.56 | 8.44 |
| Growth | 29.00 | 1.14 | 27.86 |
| Business (catalogue, not activated) | 59.00 | 2.01 | 56.99 |

Sourced variable-cost inputs (checked 2026-12-03): Resend Pro 20 USD for 50,000 emails (0.0004 per email), overage 0.90 per 1,000 (0.0009 per email); free tier 3,000 per month and 100 per day ([pricing](https://resend.com/pricing)). Cloudflare R2 storage 0.015 USD per GB-month, 4.50 per million writes, 0.36 per million reads, no egress charge, free tier 10 GB, 1M writes, 10M reads ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)).
**Not available, not invented**: per-message SMS and WhatsApp cost (country-specific carrier quotes required), Neon and Workers consumption per tenant, support cost, tax. Contribution margin therefore cannot be completed until the Owner supplies or approves those inputs. Free plan carries cost with no revenue; the only quantified Free cost today is infrastructure, which is not measured per tenant.

## OD-10: Free, Business and Enterprise capability mapping (PROPOSAL ONLY, not activated)
Evidence: catalogue rows exist for all three; `approved-plans.ts` maps only Starter and Growth, so **Free, Business and Enterprise have no capability grant and evaluate as denied (fail closed)** for every gated feature. Ungated by design: `b2b_participation`, `customer_feedback`, `data_export`.
| Capability | Free | Starter (approved) | Growth (approved) | Business (proposed) | Enterprise (proposed) |
|---|---|---|---|---|---|
| customer_feedback, data_export, b2b_participation | yes (ungated) | yes | yes | yes | yes |
| loyalty_programmes, card_design | no | yes | yes | yes | yes |
| marketing_email, segments_rfm | no | yes | yes | yes | yes |
| marketing_sms, marketing_whatsapp | no | no | yes | yes | yes |
| automation_workflows, integrations_centre, analytics_advanced | no | no | yes | yes | yes |
| sandbox | no | no | no | proposed yes | proposed yes |
| custom branding, AI summaries (catalogue flags) | no | no | AI yes | AI + branding | AI + branding |
| numeric limits | none approved | none approved | none approved | none approved | negotiated per contract |
Rule: Business = Growth capabilities plus the catalogue's higher branch/user/response ceilings; Enterprise = Business capabilities with contract-defined limits. Free stays feedback-only. To activate any of this the Owner must approve a new frozen `approved-plans.ts` entry per plan; nothing here changes code, so Free/Business/Enterprise remain denied.

## OD-11: communication allowance analysis (ANALYSIS ONLY; delivery limits remain fail closed)
Three classes, kept separate:
1. **Internal notifications** (in-app, B2B notification centre): no external provider, marginal cost about zero; no monthly allowance, only abuse protection.
2. **Transactional security messages** (verification email, password reset, sign-in alerts): must never be starved by a marketing allowance; sent to the account's own address on a user action; need a per-recipient abuse limit, not a plan allowance. Message kind `transactional` already bypasses consent checks in `delivery-gate.ts` but still requires active membership and non-suppression.
3. **Promotional external delivery** (email, SMS, WhatsApp): plan-gated, consent-gated, frequency-capped and volume-capped.

Fail-closed evidence (code, not assumption): `delivery-gate.ts` refuses marketing without an explicit frequency cap (`invalid_configuration`); `campaign.ts buildBusinessFacts` sets remaining volume to 0 when the plan has no `messages_per_month` limit, and `evaluateFeature` denies a missing limit; the only provider is the synthetic one. So **no numeric allowance is active and none was added**.

Sustainable-allowance method (candidate arithmetic for the Owner, not approved): allowance = (net plan revenue x share spent on messaging) / cost per message. With email at the Resend overage rate (0.0009) and a candidate 10% messaging share: Starter 0.844 / 0.0009 = about 937 emails per month; Growth 2.786 / 0.0009 = about 3,095. At the Pro-plan blended rate (0.0004) these double. SMS and WhatsApp cannot be computed without carrier quotes. Candidate frequency limit: at most 1 marketing message per customer per rolling 7 days per business (existing per-business policy `frequencyMax/frequencyWindowHours`). Candidate transactional abuse limit: 5 per recipient per hour. All are proposals; the Owner must approve numbers before any are written into `approved-plans.ts` or a policy row.

## OD-12: R2 staging preparation (PREPARED, nothing provisioned, no spend)
- **Selection recorded**: Cloudflare R2 is the staging object store. `assets/r2-asset-store.ts` already implements the store; `wrangler.toml` binds no R2 bucket today ("nothing in the API stores files").
- **Live check (read-only)**: the Cloudflare account INFINICUS LLC returns "Please enable R2 through the Cloudflare Dashboard" (error 10042). So R2 is **not yet enabled** on the account; enabling it and creating a bucket are the separate approvals the ruling requires.
- **Tenant isolation**: object keys come only from `objectPath({businessId, assetId})`; `checkPut` validates key shape, size (`MAX_ASSET_BYTES`) and content type before any write; the key never accepts client-supplied paths.
- **Private object access**: bucket created with no public access and no r2.dev domain or custom public domain; reads only through an authenticated API route that authorizes the caller's business, or short-lived signed URLs; CORS none by default.
- **Usage monitoring**: Cloudflare R2 metrics and billing notifications at 50 percent and 80 percent of the free tier; per-business object count and bytes (to be measured by the API at write time) before any production approval.
- **Cost estimate (assumptions stated)**: 10 GB-month, 1M writes and 10M reads are free. A staging pilot of 20 businesses x 50 MB = 1 GB, 20,000 writes, 200,000 reads costs 0 USD. At 100 GB, 1M writes and 10M reads per month: (100-10) x 0.015 = 1.35 USD storage, writes inside the free tier, reads inside the free tier, so about 1.35 USD per month, egress free.
- **Required Owner approvals before provisioning**: enabling R2 on the account, bucket name and location, the binding added to `wrangler.toml` staging env only, and the spend ceiling. Not done.

## OD-13: Apple and Google Wallet (DEFERRED, preserved)
Synthetic adapters stay (`wallet/provider-adapters.ts`, `adapter-lifecycle.ts`); the native Tentaship wallet stays first. No live external wallet provider is configured, no credentials requested, nothing activated. Verified: the integration catalogue marks external wallet providers as paid and not approved (`activation-approval.ts` holds no approvals).

## OD-14: additional paid providers (DEFERRED, preserved)
Existing authorized transactional services are unchanged. Every other provider needs an individual approval record (cost, credentials, limits, demand) in `activation-approval.ts` before activation; the file still contains no approvals, so no new provider can go live.

## Staging operations (OD-16 to OD-19)
See the section "Staging execution log" below, written as steps complete.
