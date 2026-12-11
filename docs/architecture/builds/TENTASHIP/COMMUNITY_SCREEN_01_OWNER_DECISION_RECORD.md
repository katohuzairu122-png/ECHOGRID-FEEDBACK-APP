# COMMUNITY-SCREEN-01 — Owner decision record SCR-OWNER-2026-12-11

Record: SCR-OWNER-2026-12-11 · Repository: katohuzairu122-png/ECHOGRID-FEEDBACK-APP
Status: **Proposed for Owner confirmation** (recorded verbatim in substance from the Owner's message of 2026-12-11; nothing here is implemented).
Rulings are against the SCREEN-01A register (`COMMUNITY_SCREEN_01_RECONCILIATION_AND_ROADMAP.md` section 6).

## 1. Rulings

| ID | Ruling | Conditions |
|---|---|---|
| SCR-D1 | **Approved conditionally.** Amend N-03 to permit risk-based direct publication of eligible, clean text Community posts. | Keep targeted human moderation for flagged or uncertain content. Do not bypass existing approval triggers. Implement the authorized database changes in a separate controlled development block. |
| SCR-D2 | **Approved conditionally.** Amend NETWORK-00 section 2 to permit deterministic, policy-versioned direct-publication eligibility. | Model-based assessments may escalate for review but may not independently authorize publication or impose final rejection. Every publication decision is server-authoritative, auditable and reproducible. |
| SCR-D3 | **Policy development approved.** | Prepare a versioned Community content policy for Owner approval and qualified legal review. No automated direct publication before that approval. |
| SCR-D4 | **Restricted eligibility approved.** Direct publication requires: active business account; published business profile; verified business identity; no active suspension; no disqualifying recent enforcement history. | Define enforcement thresholds, expiry periods and appeal effects before activation. |
| SCR-D8 | **Implementation approved.** Implement Community terms acknowledgement validation. | Enforcement stays disabled until the applicable Community terms are legally reviewed, approved, published and integrated with the consent workflow. |

## 2. Implementation order (Owner)
1. Complete the SCREEN-01C live checklist.
2. Validate the checklist against the real server.
3. Finalize the content policy and eligibility thresholds.
4. Prepare the N-03 and NETWORK-00 architecture amendments.
5. Develop the controlled direct-publication pathway in SCREEN-01E.
6. Complete security, migration, moderation and rollback testing.
7. Request separate Owner authorization for deployment and activation.

## 3. Release restrictions
No automatic publication activation, shared-database migration, production deployment or bypass of existing approval triggers is authorized by this record. The existing Tentaship architecture and moderation safeguards are preserved.

## 4. Engineering notes (not Owner text)
- D4 adds two inputs the current eligibility context does not have: **verified business identity** and **recent enforcement history**. The 01B policy has `business_account` and `profile_published` checks only; the identity source, the enforcement-history source and the thresholds, expiry periods and appeal effects are still undefined. They must be specified before SCREEN-01E, and the checker must treat an unknown value as not eligible.
- D2 matches the 01B design: the browser never supplies a verdict, and a model result may only move a post to `review_required`.
- D8 matches the 01B default: `termsAcknowledgementRequired` is false in the built-in policy.
- Implementation order step 1 is SCREEN-01C. This record is marked "proposed", so SCREEN-01C is not started until the Owner explicitly authorizes the block.

## 5. Owner-supplied draft text: "User Responsibility and Platform Moderation"
Supplied by the Owner with this record. **DRAFT. Not legally reviewed, not approved, not published, not wired to any consent or acceptance workflow.** It is held here as input to the Community terms review (open points D1 to D5) and to SCR-D3 and SCR-D8.

1. **Responsibility for Content.** You are responsible for the content you create, upload, submit or publish through Tentaship, including its accuracy, legality and compliance with applicable laws and Tentaship's Community Terms and Standards. You must not publish content that is unlawful, fraudulent, misleading, abusive, discriminatory, threatening, defamatory, infringing, spam-related or otherwise prohibited under applicable Community Standards.
2. **Platform Moderation Rights.** Tentaship reserves the right, subject to applicable law, to review, restrict visibility, remove or disable access to content that violates its policies, threatens users, harms the Community, infringes the rights of others or creates material security or legal risks. Tentaship may take proportionate action against accounts involved in repeated or serious violations, including temporary restrictions, suspension or termination.
3. **User-Generated Content.** Content published by users does not necessarily represent the opinions, endorsements or official statements of Tentaship or INFINICUS LLC. Users remain responsible for their own contributions. Nothing in these terms excludes or limits any responsibility or liability that Tentaship cannot lawfully exclude.
4. **Reporting and Appeals.** Community members may report content they reasonably believe violates applicable rules. Tentaship may investigate reports and take appropriate action. Where required by law or provided under platform policy, affected users will receive relevant explanations and an opportunity to appeal moderation decisions.

Notes: section 4 refers to reports and appeals that do not yet exist for business posts (conflict C-5; SCREEN-01F and 01G). The text must not be published or shown as accepted terms until those exist or the wording is adjusted by counsel.
