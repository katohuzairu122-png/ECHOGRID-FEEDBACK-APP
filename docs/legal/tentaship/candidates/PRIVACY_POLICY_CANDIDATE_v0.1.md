# Tentaship Loyalty Privacy Policy: CANDIDATE v0.1 (for Owner and counsel review)

**Status: CANDIDATE. Not approved, not published, not loaded into the Legal Center, not legal advice.** Built on the Owner's candidate of 2026-12-29 (`docs/legal/owner-policy-pack-v1.en.json`, SHA-256 `2c741394945cab98c4a68e2ca03956498cffdd8bc9b2c9b70d5b92672fe5a990`, body only) and on the verified architecture below. The 2026-12-29 Owner decision records the Owner's own responsibility for proceeding; it is not counsel review and this file does not claim any. Items in [BRACKETS] are unresolved legal or operational decisions and are not invented facts. Must stay unpublished until the Legal Center lifecycle (independent reviewer, separate publication) is completed.

## 1. Who we are and our roles
1.1 INFINICUS LLC operates Tentaship Loyalty ("Tentaship", "we"). Contact: [OWNER: legal contact, registered address and privacy contact; existing `support@echo-grid.uk` is the support channel named in the Owner candidate].
1.2 **Roles** [COUNSEL, decision R7: confirm]. Proposed: (a) Tentaship is the controller for business and staff account data, Business Network participation data, security logs, billing status and platform moderation records; (b) each participating business is the controller of its own customer relationship and loyalty data, and Tentaship acts as its processor under the Data Processing Agreement; (c) in the Business Network each business is an independent controller of partner information it receives.

## 2. Information we handle (from the actual data model)
Businesses and staff: name, email, role, branch, verification evidence and status, authentication and security records (including staff second-factor records where enabled). Customers: phone number verified by a one-time code, optional name, email and birthday, loyalty activity (visits, points, rewards, redemptions), consent records, feedback and survey answers a customer submits, messages with a business. Community: profile and content you publish. Business Network: public business profile, commercial profile and listings, partnership requests, inquiries, messages, proposals, notices, reports, moderation and acceptance records. Technical: session, device and network security signals and logs. Billing: provider-reported subscription and invoice status; never card numbers. Do not submit card numbers or unnecessary sensitive information.

## 3. Purposes and lawful grounds [COUNSEL: grounds per purpose and jurisdiction]
To provide accounts, memberships and rewards; verify customers and businesses; operate feedback, surveys, Community and the Business Network; deliver requested communications; prevent fraud and abuse; secure the service; handle requests and appeals; keep financial, consent and audit evidence; and meet legal duties. Proposed grounds: contract, legal obligation, consent where required (marketing and optional research are separate), legitimate interests where permitted. AI-assisted summaries of feedback, where a business uses them, are an optional feature [OWNER: confirm disclosure wording].

## 4. Who receives it
4.1 The participating business and its authorised staff receive programme information for that programme. Other businesses in the Business Network see only what a business publishes or shares with an accepted partner; customers never use, join or appear in the Business Network, and customer personal data is never shared through it.
4.2 **Service providers** (processors; contracts and exact data categories [OWNER: confirm each]): Cloudflare (application hosting, caching, queues, logs, file storage); Neon (database and backups, production region AWS us-east-1); Resend (email delivery); Twilio (SMS, where used); Anthropic (feedback summaries, where used); Stripe (business billing status, where used). Any change to this list is published here.
4.3 Authorities where the law requires.

## 5. Transfers [COUNSEL]
Providers above operate internationally and the production database is hosted in the United States (AWS us-east-1). Transfer mechanisms per provider and per applicable country, and any local registration, are unresolved decisions and must be confirmed before public launch. Mandatory local law prevails.

## 6. Security
Access control by role and permission, tenant isolation between businesses, authentication with one-time codes and, for staff, a second factor, audit logging, rate limits, and encrypted connections. No service is completely secure; incidents are handled and notified as the law requires [OWNER: notification timelines and internal runbook].

## 7. Retention [COUNSEL; no purge is authorised by this candidate]
Retained only as needed for the service, evidence, security and legal duties, then deleted or anonymised when lawful. Proposed Business Network periods (Owner decision 2027-01-02): records, messages and moderation records three years after the partnership ends; acceptance evidence six years after participation ends. Discovery exposure records: proposed 90 days (`docs/legal/prelaunch/POLICY_POSITIONS.md`, L-5). Other categories: [OWNER decision R1 per purpose]. Backups and point-in-time history hold data as it was (production history window currently 6 hours); erasure is not applied to backups retroactively [OWNER: confirm and define re-application after restore]. No deletion job is authorised or described as running.

## 8. Your choices and rights
Participation and Community membership are optional; marketing and research consents are separate and can be withdrawn. Depending on applicable law you may request access, correction, deletion, portability, objection or restriction and may complain to the relevant authority. Identity is verified before a request is acted on. Some records must be kept (financial, consent proof, security, legal holds). Customer erasure operations are not yet executable (`docs/privacy/DELETION-REQUEST-DESIGN.md`): [OWNER: the channel and response time to promise]. Do not email passwords or one-time codes.

## 9. Children and changes
Not directed at children; guardian authorisation is required where a child's data is processed [COUNSEL: age thresholds per country]. Material changes need a new version, notice, and fresh acceptance where required.

## 10. Unresolved decisions
Roles (R7); lawful grounds; transfers and registrations; provider contracts and data categories; retention per category (R1); breach-notification timelines; request channel and response time; age thresholds; legal contact and address.
