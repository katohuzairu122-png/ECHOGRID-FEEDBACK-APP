# Tentaship Community Content Policy for Business Posts — version 1.0.0-draft.1

**Status: DRAFT for Owner approval and qualified legal review (SCR-D3). NOT approved, NOT legally reviewed, NOT published, NOT active.** Nothing here changes any rule the platform enforces today. No automated direct publication may rely on this policy before the Owner approves it and counsel has reviewed it. This is not legal advice; every item marked **[counsel]** is a question for qualified counsel, not an answer.

Record: SCREEN-01D, 2026-12-11. Rulings: `COMMUNITY_SCREEN_01_OWNER_DECISION_RECORD.md` (SCR-D1 to D4, D8). Companions: `COMMUNITY_DIRECT_PUBLICATION_ELIGIBILITY_SPEC.md`, `COMMUNITY_ENFORCEMENT_AND_APPEALS_MATRIX.md`, `COMMUNITY_SCREEN_01D_ARCHITECTURE_AMENDMENT_PROPOSAL.md`, `COMMUNITY_SCREEN_01D_DEPENDENCIES_AND_ACCEPTANCE.md`.

## 1. Purpose and scope
- Purpose: state, in one versioned document, what a business may and may not publish as a Community post, how that is checked, who decides, and what happens when a rule is broken. It extends the interim profile policy (`BDPN_01_INTERIM_CONTENT_POLICY_DRAFT.md`) and fulfils NETWORK-00 §3 item 1.
- In scope: text Community posts authored by a business (plus the optional single link and, where allowed, one picture).
- Out of scope: official Tentaship posts (always two human approvers), customer-created content (not in v1, NETWORK-00 §7), business profiles (interim BDPN policy), sponsored or paid content (NETWORK-00 §8), Tentaship Badges, Shuffle and Drops.
- Language of record: English. Translations are drafts until approved per language (Legal Center translation status); a translation never overrides the English text.

## 2. Policy identity, versioning and binding
| Item | Rule |
|---|---|
| Document id and version | `community-content-policy`, semantic version; this draft is `1.0.0-draft.1`. |
| States | DRAFT → OWNER_APPROVED → COUNSEL_REVIEWED → PUBLISHED (Legal Center, slug `community-standards`) → ACTIVE (bound to a screening policy). A document is immutable once PUBLISHED. |
| Machine binding | One **publication policy bundle** binds three versions: this document version, the screening rule-set version (replaces `builtin-provisional-1`) and the eligibility-rules version (companion spec). The bundle is the only thing a publication decision may reference. |
| Change control | Any change to wording that alters a rule, a category, a threshold or a consequence is a new version with a new bundle. Prior versions and bundles are retained. Active bundles are never edited. |
| Approvals recorded | Owner approval reference, counsel review reference, publication reference and activation evidence are stored with the bundle. The system never records an approval for anyone but the actual approver. |
| Decision binding | Every screening or moderation decision records the bundle version it applied, so a decision can be explained under the rules that were in force. |

## 3. Part A — Objective content requirements (machine-checkable)
These mirror what the platform already enforces (`network-post.ts`, `community-screening.ts`). A failed requirement is a **correction**, never a penalty, and never a strike.

| ID | Requirement | Verdict when not met |
|---|---|---|
| CR-01 | 1 to 2000 characters of plain text | correction required |
| CR-02 | No markup, control characters or formatting syntax | correction required |
| CR-03 | Language is one of the supported content languages | correction required |
| CR-04 | No mentions (@) and no hashtags | correction required |
| CR-05 | No email addresses or phone numbers in the text (contact is through the business profile) | correction required |
| CR-06 | At most one link; https only; no embedded credentials | correction required |
| CR-07 | A link must point to the business's own published website (or its subdomains) | correction required |
| CR-08 | Not an exact repeat of one of the business's recent posts | correction required |
| CR-09 | Within the business's posting limit for the period | correction required |
| CR-10 | A picture, if any, must be a ready image owned by the same business | correction required |

Wording rules below (Parts B and C) never cause an automatic rejection. They route a post to a human.

## 4. Part B — Prohibited content (proposed categories)
Categories reuse the existing code-owned reason codes so decisions stay explainable and auditable. **Definitions are plain-language product wording; [counsel] to finalize each, including jurisdiction-specific scope.** Severity is a proposal for the enforcement matrix.

| ID | Reason code | Prohibited | Non-exhaustive examples | Proposed severity |
|---|---|---|---|---|
| PC-01 | `threats` | Content that threatens violence or serious harm to a person or group | "We will hurt you" | S1 |
| PC-02 | `hate_or_harassment` | Content that attacks, demeans or harasses people on the basis of protected characteristics, or targets an individual with abuse | slurs, targeted abuse | S1 |
| PC-03 | `sexual_content` | Sexually explicit content | explicit text | S1 |
| PC-04 | `illegal_goods_services` | Offering or promoting goods or services that are unlawful in the markets served **[counsel: list]** | counterfeit goods, forged documents | S1 |
| PC-05 | `fraud_or_scam` | Deceptive schemes to obtain money, data or access | guaranteed-return schemes, advance-fee requests | S1 |
| PC-06 | `impersonation` | Posing as another person or business, or as Tentaship | another brand's name, "official Tentaship partner" without approval | S2 |
| PC-07 | `personal_data` | Exposing personal information of any person (including customers) | home address, ID number, customer names | S2 |
| PC-08 | `misleading_claim` | A statement that is false, unverifiable or likely to mislead (price, results, awards, health or safety effect) | invented ratings, "100% safe", miracle cures | S2 |
| PC-09 | `unsafe_link` | A link that is deceptive, malicious or hides its destination | redirectors, look-alike hosts | S2 |
| PC-10 | `competitor_disparagement` | Unfounded attacks on a named competitor | unsupported accusations | S3 |
| PC-11 | `spam_or_duplicate` | Repetitive, near-duplicate or flooding content | the same offer reposted with trivial changes | S3 |

Misleading promotions: a post may not state an offer the business cannot or will not honour; an offer needs its key terms in the post (NETWORK-00 §3.3) **[counsel: disclosure rules per market]**.

## 5. Part C — Restricted subjects (always a human decision)
Content on these subjects is not prohibited by itself. Because wording rules cannot judge it reliably, it is **never published directly** and always goes to targeted human review. The checker flags these with deterministic wording lists where a list exists, and treats uncovered languages and pictures as "cannot assess".

| ID | Subject | Why review |
|---|---|---|
| RT-01 | Health, medical, wellness or safety claims | Claims must be substantiated |
| RT-02 | Financial products, investment, credit, crypto | Regulated, scam-prone |
| RT-03 | Legal, tax or professional-advice claims | Regulated |
| RT-04 | Alcohol, tobacco, vaping, gambling, other age-restricted goods | Age and market rules |
| RT-05 | Content about or directed at minors | Child-safety duty of care |
| RT-06 | Offers with prices, discounts, contests, prize draws or giveaways | Misleading-promotion and promotion-law risk; separate from Tentaship Drops |
| RT-07 | Awards, ratings, rankings, certifications, endorsements or customer testimonials | Verifiability |
| RT-08 | Comparative claims about other businesses | Competitor-disparagement risk |
| RT-09 | Political, election or campaign content | Platform neutrality, market rules |
| RT-10 | Any post with a picture (until picture screening exists, SCR-D5) | Pictures are not machine-assessed |
| RT-11 | Any post in a language the rule set does not cover (today Arabic) | No reliable wording check |
| RT-12 | A repeat submission after a rejection of the same post | Prior reviewer concern |

## 6. Part D — Author responsibility and platform rights (proposed wording, for counsel)
Derived from the Owner's draft "User Responsibility and Platform Moderation" (decision record §5), reconciled with what the platform can actually do today. **DRAFT. Not for display, acceptance or publication until counsel has settled it.**

1. **Responsibility for content.** The business that publishes a post is responsible for it, including its accuracy, lawfulness and compliance with this policy and the Community Standards. The person who submits a post on the business's behalf confirms they are authorised to do so.
2. **Review and moderation rights.** Tentaship may, subject to applicable law, review content, restrict its visibility, remove it or disable access to it where it breaches this policy, harms users or the Community, infringes others' rights, or creates a material security or legal risk, and may take proportionate action on accounts involved in repeated or serious breaches, including loss of direct publication, temporary restriction, suspension or termination, as set out in the Enforcement and Appeals Matrix.
3. **Automated checks are guidance.** Automated checks help a business correct its post and help Tentaship decide whether human review is needed. They are not legal, safety or compliance advice, and passing them does not mean a post complies with the law or this policy.
4. **Published content is the business's own.** A post does not represent the views, endorsement or official statements of Tentaship or INFINICUS LLC.
5. **No exclusion of non-excludable duties.** Nothing in this policy excludes or limits any responsibility or liability that Tentaship cannot lawfully exclude, and author responsibility does not remove Tentaship's own legal obligations (for example, to act on valid notices or to meet obligations that apply to it in a market). **[counsel: scope]**
6. **Reports and appeals.** Tentaship will offer a way to report a post and to appeal a moderation decision, and will tell the affected business why a decision was made, as set out in the matrix. Clause 6 may be shown to businesses only when those mechanisms exist (SCREEN-01F and 01G); until then the clause must not be published.

Counsel notes on the Owner's draft: (a) its clause 4 promises reports and appeals that do not yet exist for business posts; (b) "applicable Community Standards" must resolve to the published `community-standards` version, not to this working draft; (c) "temporary restrictions, suspension or termination" needs a defined process and notice, now in the matrix; (d) where this text sits (Business Services Agreement, Community Standards, or both) is a counsel decision, see the amendment proposal §5.

## 7. Part E — Explanations and transparency
- Every correction, review routing, rejection and enforcement decision shows the policy reference (`PC-xx`, `RT-xx` or `CR-xx`) and a plain-language reason. Reason codes come from the code-owned list.
- Decisions that involved automated checks say so; the final decision to restrict or remove is always taken by a person.
- A public "how moderation works" page is recommended before activation (NETWORK-00 G-3). It makes no timeframe promise.

## 8. Part F — Review and updates
Owner is accountable for the policy (G-2). Counsel reviews each version before activation. Material changes require business re-acknowledgement (see eligibility spec EL-06). Classification of "material" is a counsel decision.

## 9. Assumptions, risks, open points
- Severity assignments, example lists and the restricted-subject list are proposals; none have been tested against real content volumes.
- The built-in wording lists are small, English/French/Spanish only and review-only. They are not a content-safety system and must not be described as one.
- Open for Owner: approve, amend or reject each category and severity; the list behind PC-04 (jurisdiction-specific); whether RT-06 offers should be allowed for direct publication once offer terms can be verified.
- Open for counsel: all **[counsel]** items, the placement of Part D, jurisdiction variants, approved translations.

## 10. Changelog
- 2026-12-11: 1.0.0-draft.1 created (SCREEN-01D). Not approved.
