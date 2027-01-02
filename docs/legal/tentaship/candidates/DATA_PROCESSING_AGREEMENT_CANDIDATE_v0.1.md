# Tentaship Loyalty Data Processing Agreement: CANDIDATE v0.1 (for Owner and counsel review)

**Status: CANDIDATE. Not approved, not published, not legal advice, no counsel review is claimed.** Proposed controller-to-processor terms between a participating business (the "Business", controller) and INFINICUS LLC operating Tentaship Loyalty ("Tentaship", processor) for customer and programme personal data. Roles are proposed, not decided (decision R7). [BRACKETS] are unresolved decisions. No version of this agreement exists in the Legal Center of staging or production (0 versions, read-only check 2027-01-02).

## 1. Scope and roles
1.1 The Business decides why and how customer and programme personal data is processed; Tentaship processes it on the Business's documented instructions through the Tentaship service. [COUNSEL: confirm roles; Tentaship remains controller for its own account, security, billing-status and moderation data (Privacy Policy section 1.2).]
1.2 Subject matter and duration: the loyalty, feedback, survey, Community and messaging features the Business uses, for as long as the Business uses the service plus the retention in section 9.
1.3 Categories of data subjects: the Business's customers and staff. Categories of data: as listed in the Privacy Policy section 2.
1.4 Business Network: each business is an independent controller of partner information it receives (Participation Terms 9.1); this agreement does not cover that exchange.

## 2. Processor obligations
2.1 Process only on the Business's instructions, which are the Business's use of the service's features and settings, and tell the Business if an instruction appears unlawful.
2.2 Confidentiality: staff and contractors with access are bound by confidentiality; access is role-based, tenant-isolated and audit-logged.
2.3 Security: the measures in the Privacy Policy section 6 [OWNER: attach the technical and organisational measures schedule].
2.4 Assist the Business with data-subject requests and security, impact assessments and consultations, to the extent the service allows. Tentaship does not perform processor-side erasure at providers on its own [as documented in `docs/privacy/DRAFT-POLICY-PACK.md` section 7].
2.5 Do not use Business customer data for Tentaship's own marketing or sell it. Customer data is not shared between businesses.

## 3. Sub-processors [OWNER: confirm each contract and data categories]
Cloudflare (hosting, caching, queues, logs, file storage); Neon (database and backups; production region AWS us-east-1); Resend (email); Twilio (SMS); Anthropic (feedback summaries, optional); Stripe (billing status). Tentaship stays responsible for its sub-processors, will impose equivalent obligations, and will give [OWNER: notice period, proposed 30 days] notice of changes; the Business may object on reasonable grounds [COUNSEL: consequences of objection].

## 4. Transfers [COUNSEL]
Processing and hosting occur outside some Businesses' countries (including the United States). The transfer mechanism per destination is an unresolved decision.

## 5. Personal-data breach
Tentaship notifies the Business without undue delay after becoming aware of a breach affecting its data and provides the information reasonably needed [OWNER/COUNSEL: the stated time limit, for example 72 hours].

## 6. Audits and information
Tentaship provides information reasonably needed to show compliance and allows reasonable audits [COUNSEL: scope, frequency, cost, and substitution by independent reports].

## 7. Data-subject requests
Tentaship forwards requests it receives to the Business and supports the Business's responses. Identity is verified before action. [OWNER: response timeline.]

## 8. Return and deletion
On termination the Business can obtain its data through the available exports for [OWNER: period]; Tentaship then deletes or anonymises it when lawful, except records that must be kept (financial, consent proof, security, legal hold). No purge is authorised by this candidate; deletion occurs only when an approved process exists. Backups are overwritten on their own cycle.

## 9. Retention alignment
Retention periods match the Privacy Policy section 7 [OWNER: R1 per category].

## 10. Liability and law
[COUNSEL, REQUIRED BEFORE PUBLIC LAUNCH: liability, indemnity, governing law, jurisdiction.]

## 11. Unresolved decisions
Roles (R7); sub-processor contracts and categories; transfers; breach time limit; audit terms; deletion and export periods; technical measures schedule; liability and law.
