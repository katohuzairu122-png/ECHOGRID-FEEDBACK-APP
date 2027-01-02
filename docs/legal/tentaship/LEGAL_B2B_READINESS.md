# LEGAL-B2B-READINESS: readiness report, reconciliation plan and compliance register

Date 2027-01-02. Status: prepared as FILES ONLY for Owner review. Nothing was entered in the Legal Center, approved, published, activated, migrated or deployed. No counsel review is claimed anywhere.

## 1. Deliverables
| Item | File | Status |
|---|---|---|
| Privacy Policy | `candidates/PRIVACY_POLICY_CANDIDATE_v0.1.md` | candidate, unresolved items bracketed |
| Data Processing Agreement | `candidates/DATA_PROCESSING_AGREEMENT_CANDIDATE_v0.1.md` | candidate, no prior text existed |
| Moderation and Appeals Policy | `candidates/MODERATION_APPEALS_POLICY_CANDIDATE_v0.1.md` | candidate |
| B2B terms v0.3 (clauses 5.2, 6.2, 14.2 corrected) | `B2B_PARTICIPATION_TERMS_DRAFT_v0.3.md` | draft, still carries pin slots (intended) |
| Activation guard | `b2b-participation.service.ts` (`B2B_TERMS_UNRESOLVED_PLACEHOLDERS`) + 2 tests | implemented, tested locally (7/7), CI pending |

Reuse: Privacy Policy keeps the Owner candidate of 2026-12-29 structure and wording (recorded as Owner decision, not counsel review), adds the verified data model, providers (`docs/privacy/DRAFT-POLICY-PACK.md` s.7), Neon region (AWS us-east-1, 6 h history, read from the project), the 3-year and 6-year periods of decision 5A/4C, and the 90-day discovery-exposure proposal (L-5).

## 2. Verified runtime facts behind the clause corrections
- Message and proposal reads/writes sit behind `requireCommercialCaller` / `requireCommercialPartnership` (403 `ENTITLEMENT_REQUIRED`), and the service reads only an ACTIVE partnership with both businesses actively participating. An ended partnership's messages are therefore not readable in the product.
- Terminate, reject, cancel, withdraw and the lifecycle history routes are not entitlement-gated, so exit rights survive a lapse.
- **Gap G1:** nothing denies conversation access when a business has not accepted a NEWER terms version (`acceptedCurrent` is only reported by the overview). Clause 14.2 states the intended rule and carries an engineering note. Options: (a) enforce in a follow-up code block (no migration needed), (b) reword 14.2. Not silently built here.
- **Gap G2:** no in-product appeal exists for Business Network decisions (only Community post and customer appeals). Policy s.4.5 says so; Owner chooses build or support-channel process.

## 3. Version and digest reconciliation plan
Two digests exist and must not be confused:
- Legal Center digest = SHA-256 of `title \n body \n locale \n jurisdiction` (NFC), computed by the system when a version is created or edited; the body is immutable once submitted.
- B2B terms digest = SHA-256 of the terms text, restated by the activating administrator.
Sequence (each pin must exist before the text that cites it is frozen):
1. Enter Privacy Policy, DPA, Appeals Policy as drafts (locale en, jurisdiction GLOBAL); record each system-assigned version id and content digest.
2. Submit, independent approval, independent publication (section 5) with a truthful review reference, e.g. "Owner decision 2027-01-02; counsel review not obtained".
3. Replace the two `[PIN REQUIRED: ...]` slots in terms 9.2 with the published version ids and digests; remove the ENGINEERING NOTE (or close G1). Enter as terms version v0.3 (new digest).
4. Independent review, then activation with the digest restated. Staging only.
Stale-version rule: any later edit changes the digest, so the earlier approval no longer matches; a superseded or unpublished pin must be re-pinned.

## 4. Synthetic acceptance tests (staging, existing Legal Center; run by the Owner with a second reviewer)
| # | Test | Expected |
|---|---|---|
| T1 | Author submits own draft | allowed; author approves own version: refused `LEGAL_SEPARATION_OF_DUTIES` |
| T2 | Author publishes own approved version | refused |
| T3 | Edit after submission (SQL or API) | refused, text immutable |
| T4 | Publish unapproved / skip states | refused `LEGAL_STATE_CONFLICT` |
| T5 | Publish v2 over v1 | v1 becomes superseded, history kept |
| T6 | Terms text with `[PIN REQUIRED...]` reviewed and approved, then activate with correct digest | refused `B2B_TERMS_UNRESOLVED_PLACEHOLDERS` (new guard) |
| T7 | Activate with wrong digest | refused `B2B_TERMS_DIGEST_MISMATCH` |
| T8 | Activate unapproved or rejected draft | refused `B2B_TERMS_NOT_APPROVED` |
| T9 | Activate without naming the current active version | refused `B2B_TERMS_SUPERSEDE_MISMATCH` |
| T10 | Terms pinned to a version later superseded | re-pin required before activation (procedure, human check) |
Existing automated coverage: `test/integration/legal-document-governance.integration.test.ts` (T1-T5), `b2b-activation.integration.test.ts` and `b2b-terms-lifecycle.test.ts` (T6-T9). The new guard tests (T6 detection) are unit level; the integration suite needs the local database and was NOT run in this block.

## 5. Independent reviewer requirement (separation of duties)
Read-only check of staging (2027-01-02): exactly ONE active platform staff account, and it is the administrator. Both the Legal Center (author cannot approve or publish own version) and the terms lifecycle (different administrator must review) therefore cannot complete with the Owner alone, and must not be bypassed or faked.
Legitimate options (Owner's choice): (a) a second real person is invited as platform administrator or given `legal:approve` / `legal:publish` on staging, using their own mailbox and authenticator; (b) for counsel review, the reviewer records their firm and reference in the review reference field, and that person also needs the approver account; (c) until then the drafts stay unentered. Synthetic "approver" accounts owned by the same person are NOT an acceptable independent review and must not be created for production legal text.

## 6. Compliance register
| Area | State | Evidence / open item |
|---|---|---|
| Privacy Policy text | candidate | roles R7, grounds, transfers, retention R1, breach timelines, request channel: OPEN, counsel |
| DPA text | candidate | sub-processor contracts, transfers, liability, audits: OPEN, counsel |
| Appeals policy | candidate | response target, enforcement text, reporter shielding, G2: OPEN |
| Terms v0.3 | draft | pins (decision 6) open; G1 open; 13.2 liability/law deferred; research publication disabled |
| Legal Center versions | 0 of 4 published | staging and production |
| Independent reviewer | BLOCKED | one staff account |
| Activation guard | implemented, tested locally | CI pending |
| Migration | none needed | no schema change in this block |
| Production | untouched | transitions closed, 0216 not applied |
| Counsel-required provisions | OPEN before public B2B launch | liability, governing law, jurisdiction, translations, confidentiality/retention/sanctions, cross-border |

## 7. Independent work that can continue now
G1 enforcement design (no migration), G2 appeal route design, R01C inline terms acceptance once terms exist, Community C1-C6 decisions.
