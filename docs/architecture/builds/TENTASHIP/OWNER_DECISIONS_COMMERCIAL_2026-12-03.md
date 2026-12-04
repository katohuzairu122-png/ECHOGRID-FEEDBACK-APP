# Owner decisions: commercial, communications, storage and providers (STG-COM-01)

Status: **PROPOSAL ONLY. Nothing here is activated.** Source analysis: `OWNER_RULINGS_CCP_PHASE2_2026-12-03.md` (OD-09 to OD-14). Approved prices and credit allocations are preserved unchanged: Starter 900 cents per month (9000 per year), Growth 2900 (29000), Business 5900 (59000, catalogue only), Enterprise custom, Free 0; whole-credit discounts per PC-ECON/2.

## 1. Decisions requested
| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Are catalogue numbers (`maxBranches`, `maxUsers`, `monthlyResponses`) display values or enforcement limits? | Treat as display/seed values until you approve enforcement | Two mechanisms exist; the gate reads separate limits that are absent for every plan |
| D2 | Capability map for Free / Starter / Growth / Business / Enterprise | Approve the table in section 2 | Matches the approved Starter and Growth grants; Business adds sandbox; Enterprise by contract |
| D3 | Numeric limits (branches, cashiers, messages per month, active automations) | Do not set any until you approve numbers; they fail closed | Avoid accidental over-grant |
| D4 | Marketing allowances | Candidate: about 937 emails per month Starter, about 3,095 Growth (10% of net revenue on messaging at the Resend overage rate); 1 marketing message per customer per rolling 7 days; 5 transactional messages per recipient per hour | Arithmetic below; SMS/WhatsApp need carrier quotes |
| D5 | Enable Cloudflare R2 for staging | Approve only with a spend ceiling (suggest 5 USD per month) | Staging pilot sits inside the free tier |
| D6 | Apple / Google Wallet | Keep deferred | Synthetic adapters remain; native wallet first |
| D7 | Other paid providers | Keep deferred; approve one at a time | `activation-approval.ts` holds no approvals |

## 2. Capability mapping
| Capability | Free | Starter | Growth | Business | Enterprise |
|---|---|---|---|---|---|
| feedback, data export, B2B participation (ungated) | yes | yes | yes | yes | yes |
| loyalty programmes, card design | no | yes | yes | yes | yes |
| email marketing, RFM segments | no | yes | yes | yes | yes |
| SMS, WhatsApp | no | no | yes | yes | yes |
| automation, integrations centre, advanced analytics | no | no | yes | yes | yes |
| sandbox | no | no | no | proposed | proposed |
| AI summaries / custom branding | no | no | AI | AI + branding | AI + branding |
| numeric limits | none approved | none approved | none approved | none approved | per contract |
Free, Business and Enterprise currently have no grant and are denied (fail closed).

## 3. Unit economics (USD per account per month; assumed card fee 2.9% + 0.30, to be checked against the actual account rate)
| Plan | Price | Card fee | Net |
|---|---|---|---|
| Starter | 9.00 | 0.56 | 8.44 |
| Growth | 29.00 | 1.14 | 27.86 |
| Business (not active) | 59.00 | 2.01 | 56.99 |
Email cost 0.0009 per email at Resend overage, 0.0004 on the 50,000-email Pro plan (resend.com/pricing, checked 2026-12-03). Not available and not invented: SMS and WhatsApp per-message cost, Neon/Workers cost per tenant, support cost, tax. Contribution margin therefore cannot be finalized until you supply these.

## 4. External messaging cost
Allowance = net revenue x messaging share / cost per message. At a 10% share: Starter 0.844 / 0.0009 is about 937 emails; Growth 2.786 / 0.0009 is about 3,095 (double at the Pro rate). SMS and WhatsApp: carrier quotes per country required.

## 5. Cloudflare R2
R2 is not enabled on the INFINICUS LLC account (API error 10042). Costs: storage 0.015 USD per GB-month, 4.50 per million writes, 0.36 per million reads, no egress; free tier 10 GB, 1M writes, 10M reads (developers.cloudflare.com/r2/pricing). Staging pilot (20 businesses, 1 GB): 0 USD. 100 GB with 1M writes and 10M reads: about 1.35 USD per month. Needs your approval to enable R2, a bucket name/location, a staging-only binding and a spend ceiling. Tenant-scoped keys, private access only, no public domain.

## 6. Wallet and provider prerequisites
- Apple Wallet: Apple Developer Program membership, a Pass Type ID and signing certificate (confirm the current membership fee with Apple), pass web service endpoint, per-pass design review.
- Google Wallet: Google Wallet issuer account approval and a service account with Wallet Objects API access (confirm current terms with Google).
- Any other paid provider: an approval record with cost, credentials, limits and demand in `activation-approval.ts`, credentials stored as secrets only, a staging trial before production.
None of these is in place; no credentials were requested.

## 7. Decisions presented separately (D1 to D7)
Cost evidence is only what section 3 to 5 cite; missing inputs are named, not estimated.

### D1. Catalogue numbers: display values or enforcement limits?
- Existing approved policy: catalogue seeds billing display (`maxBranches`, `maxUsers`, `monthlyResponses`); `ENTITLEMENT_ENFORCEMENT_ENABLED` is off.
- Proposed: keep them display/seed only until you approve enforcement. Numerical limits: none enforced.
- Cost evidence: none needed. Missing inputs: none.
- Consequence if you rule "enforcement": customers above a number would be blocked at once; each number then needs a migration-safe rollout.
- Recommended ruling: display only for now.

### D2. Capability map (Free, Starter, Growth, Business, Enterprise)
- Existing: Starter and Growth grants only; Free, Business and Enterprise are denied (fail closed).
- Proposed: the table in section 2.
- Limits: none. Cost evidence: none beyond section 3. Missing: Business and Enterprise support cost.
- Consequence: nothing changes until a frozen `approved-plans.ts` entry is approved per plan; without it Business and Enterprise buyers get no gated feature.
- Recommended ruling: approve the table as the target, activate nothing yet.

### D3. Numeric limits (branches, cashiers, messages per month, active automations)
- Existing: absent for every plan; absent limit means zero remaining volume.
- Proposed: none until you supply numbers.
- Cost evidence: per-email cost only (section 3). Missing: Neon/Workers cost per tenant, SMS and WhatsApp cost.
- Consequence: marketing volume stays zero for every plan until limits exist.
- Recommended ruling: approve numbers for Starter and Growth after you confirm the cost inputs.

### D4. Marketing allowances
- Existing: no allowance; frequency cap required by the delivery gate.
- Proposed (arithmetic, not approved): about 937 emails per month Starter, about 3,095 Growth at a 10% messaging share and the Resend overage rate; 1 marketing message per customer per rolling 7 days; 5 transactional messages per recipient per hour.
- Cost evidence: Resend 0.0009 per email overage, 0.0004 on the Pro plan. Missing: SMS and WhatsApp per-message cost, the real messaging share.
- Consequence: email only; SMS and WhatsApp stay blocked.
- Recommended ruling: approve the 7-day frequency cap and the transactional limit now; hold the volume numbers until the share is chosen.

### D5. Cloudflare R2 for staging
- Existing: no bucket; R2 not enabled on the INFINICUS account (error 10042).
- Proposed: enable for staging only, private bucket, staging binding only, spend ceiling 5 USD per month.
- Cost evidence: free tier 10 GB, 1M writes, 10M reads; about 1.35 USD per month at 100 GB. Missing: expected real usage.
- Consequence: without it, business logos and card images have no object store.
- Recommended ruling: approve with the ceiling; I will not enable it without your instruction.

### D6. Apple and Google Wallet
- Existing: synthetic adapters only; native Tentaship wallet first.
- Proposed: keep deferred. Cost: Apple developer membership fee and Google issuer terms to be confirmed with each vendor.
- Consequence: no external wallet passes.
- Recommended ruling: defer.

### D7. Other paid providers
- Existing: Resend (email) and the current transactional services only; no approval records in `activation-approval.ts`.
- Proposed: one approval record per provider with cost, credentials, limits and demand.
- Cost evidence: none collected. Consequence: no new provider can go live.
- Recommended ruling: defer; approve individually when a business case exists.

## 8. Customer-acquisition commercial decisions (consolidated directive, 2026-12-04)

Registered as **unresolved**. Nothing below is invented, priced, activated or enforced; existing prices, credits and subscription obligations are preserved.

| # | Decision | Status |
|---|---|---|
| A1 | Customer acquisition prices | UNRESOLVED |
| A2 | Chargeable acquisition events (what counts as an acquired customer) | UNRESOLVED |
| A3 | Attribution windows | UNRESOLVED |
| A4 | Acquisition verification rules (a QR scan alone never proves a purchase) | UNRESOLVED |
| A5 | Credit conversion rates (existing credits stay as purchased) | UNRESOLVED |
| A6 | Campaign fees | UNRESOLVED |
| A7 | Refund policy for acquisition services | UNRESOLVED |
| A8 | Messaging limit: 30 new customer conversations per staff member per hour | **RULED (Owner, 2026-12-04): retained at 30; applies to new initiation only; centrally configurable by platform administration; no multiplying through several staff identities; no messaging charges.** Other commercial usage limits remain UNRESOLVED |
| A9 | New subscription prices or replacement subscription agreements | UNRESOLVED |
| A10 | Whether general functionality stays gated by the existing plan entitlements (D1 to D3 above) | UNRESOLVED |
| A11 | Public business directory fields and opt-in | **RULED (Owner, 2026-12-04): extend BDPN; fields: name, logo, cover image, category, description, country/city, published branches, hours, approved website, approved social links, explicitly published contact, published loyalty programmes, profile link, Join action, genuine verification status; explicit opt-in; owners/managers publish, update, withdraw; suspended/deleted/unpublished never appear; independent of B2B and paid acquisition; no new directory; LP-07 not activated.** Implementation staged: see roadmap §9 |
| A12 | Real support-channel destinations (WhatsApp, Telegram, social, help centre) | **RULED (Owner, 2026-12-04): URLs supplied separately; configuration-driven visibility; hide unconfigured; no placeholders.** Destinations still to be supplied |

