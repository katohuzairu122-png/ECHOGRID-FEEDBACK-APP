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
