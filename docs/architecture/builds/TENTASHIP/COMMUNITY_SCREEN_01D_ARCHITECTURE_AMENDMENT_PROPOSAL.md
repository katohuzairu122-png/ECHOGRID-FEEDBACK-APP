# SCREEN-01D — Architecture amendment proposal (N-03, NETWORK-00, Legal Center reconciliation)

**Status: PROPOSAL for Owner ratification (SCR-D1, SCR-D2). The existing documents named below are NOT edited by this block; they change only when the Owner ratifies this proposal, in a later authorized block.** No code, migration, control or rule changes here. Not legal advice.

Sources: `decisions/ECHO_GRID_NETWORK_ARCHITECTURE_AMENDMENT_V1_PROPOSED.md` (N-03, D-14), `builds/NETWORK/NETWORK_00_MODERATION_AND_GOVERNANCE.md`, `builds/NETWORK/NETWORK_01_OFFICIAL_PUBLISHING_FOUNDATION.md`, the SCREEN-01A conflicts C-1 to C-6, the SCREEN-01B/01C documents and Legal Center 01A to 01I.

## 1. Purpose and scope
Give the Owner the exact amended wording, the exact technical authority change, and the conditions under which each amendment may take effect, so SCREEN-01E can be authorized against settled text. Resolves conflicts C-1 to C-4 on paper; C-5 and C-6 are resolved by SCREEN-01F/01G and Owner decisions SCR-D6/D7.

## 2. Exact textual amendments

### 2.1 N-03 (parent decision record, row N-03)
| | Text |
|---|---|
| Current | "Moderation timing for business and official posts. **Pre-moderation in v1**, consistent with D-14." |
| Proposed | "Moderation timing for **official** posts: pre-moderation, two distinct human approvers (unchanged). Moderation timing for **business** posts: pre-moderation by default. **A business post may become visible without prior human approval only through the Direct-Publication Path** (SCREEN-01E): when a server-computed, policy-versioned, reproducible `publish_direct` decision exists for that exact revision, the business meets every eligibility condition of the Eligibility Specification, and the independent control `COMMUNITY_DIRECT_PUBLICATION_ENABLED` is on. Posts that are flagged, uncertain, high-risk or from an ineligible business go to targeted human review. Human approval remains valid and unchanged. Every directly published post remains subject to reports, reassessment, suspension and appeal." |
| Conditions to take effect | Content policy approved by Owner and reviewed by counsel (SCR-D3); eligibility thresholds approved; SCREEN-01E to 01H complete and tested; Owner's separate activation instruction. |

### 2.2 D-14 ("every edit reviewed")
Proposed: "Every edit creates a new revision. A new revision is either approved by a human before it becomes live, or published directly under the same Direct-Publication Path with its own decision; the previous live revision stays visible until a new one is approved or directly published, unless suspended."

### 2.3 NETWORK-00 §2 (moderation model)
| Aspect | Current | Proposed |
|---|---|---|
| Timing (N-03) | Pre-moderation for all | Pre-moderation by default; Direct-Publication Path for eligible clean text posts (2.1); official posts unchanged |
| Machine checks | Deterministic validation only; **no automated approval or rejection decisions**; assistance advisory and logged | Deterministic, versioned screening is authoritative for **correction guidance, risk routing and direct-publication eligibility**. It may authorize publication **only** as defined in 2.1. It never rejects a post by wording alone: a wording match routes the post to a human. A model-based assessment, if ever adopted (SCR-D9), may only escalate to review; it may not authorize publication or impose a final rejection |
| Decisions | Approve, reject with reason, suspend, lift, remove | Unchanged for humans; the system may record `publish_direct`, `route_to_review` or `correction_required` outcomes, each with bundle version, reasons and facts snapshot |
| Appeal | Resubmission is the path (D-15); no promised timeframe | Resubmission stays available. Adds an appeal against rejection, post suspension or removal and enforcement levels (matrix §7), decided by a different reviewer; no public timeframe |
| Auditability | Every action in `audit_log` | Plus append-only decisions, enforcement ledger and appeals; every decision reproducible from its stored snapshot |

### 2.4 NETWORK-00 §3 (policy requirements)
Keep "must exist, in writing, before any business can publish". Add: "For direct publication the written policy is the versioned **Community Content Policy** (Owner-approved, counsel-reviewed, published through the Legal Center as `community-standards`, bound to a publication policy bundle). No bundle, no direct publication." Item 4 (reason codes) is satisfied by the existing code-owned list, extended only by a new bundle.

### 2.5 NETWORK-00 §4, §5, §6, §10
- §4 Reporting: extend "who can report" and handling to **business posts** (SCREEN-01F). G-1 (auto-hide) remains **not adopted**; urgent categories use human "hide pending review" (matrix row 8).
- §5 Abuse table: add rows (a) *gaming of direct publication* — control: eligibility conditions, volume limits, resubmission rule; detection: replay, report rates; response: L1 to L3; (b) *screening bypass* — control: server-authoritative decision, digest binding, trigger; detection: audit and replay; response: revoke bundle, control off; (c) *abusive reporting* — control: rate limits, collapse of duplicates; response: reporter restriction.
- §6 Operations minimum: add the matrix §12 minimums, including a documented "direct publication off" switch.
- §10: G-5 (suspension thresholds) answered by eligibility spec §4 once the Owner ratifies the numbers; G-1 stays open.

### 2.6 NETWORK-01 (statement of pre-moderation)
Replace "nothing is visible before two distinct non-author approvals; enforced by trigger as well as service" with: "Official posts: unchanged. Business posts: nothing is visible before either one distinct non-author human approval, or an explicit server-issued `publish_direct` decision for that exact revision and bundle; both enforced by trigger as well as service."

## 3. Exact technical authority change (the only place authority moves)
1. **Trigger `network_post_guard_trg`** (migrations 0077, 0091) today requires an approver. It gains a second, **narrow** evidence path for `content_class = 'business'` only: a row in `community_screening_decisions` that (a) has outcome `publish_direct`, (b) matches this revision's `content_digest` and the active bundle, (c) is recent (a short validity window, proposed 5 minutes), (d) was written by the runtime role through the publication service, and (e) is honoured only while the independent control is on **and** the bundle is active. All existing conditions (published profile, active business, author is not approver) stay. Official posts keep two approvers and never accept this path.
2. The control is evaluated in the service and mirrored by a database setting so a direct SQL session cannot enable the path by omission; absent or unreadable control = path closed.
3. A unique key (revision, digest, bundle) plus a row lock makes publication idempotent.
4. All guards stay `ENABLE ALWAYS`. Direct-SQL publication without an approver **or** a valid decision remains refused (existing test, extended).
5. Rollback: turning the control off closes the path at once; existing live posts are unaffected; the trigger change is reversible by a down-migration that restores the approver-only rule (tested before any shared database is touched).

## 4. New or changed records (names are proposals)
`publication_policy_bundles` (immutable, one active); `community_enforcement_actions` (append-only ledger); `community_post_reports` (business-post subject); `community_moderation_appeals`; `business_posting_acknowledgements` (section 5); extension of `community_screening_decisions` with the facts snapshot and publication outcome. Each needs runtime-role manifest entries (append-only: INSERT, SELECT), customer-data inventory classification and migration governance. **Shared-database application needs the Owner's explicit instruction.**

## 5. Community terms and the Legal Center (SCR-D8)
### 5.1 What exists
| Item | Fact |
|---|---|
| Legal Center | 14 governed documents with lifecycle DRAFT → IN_REVIEW → APPROVED → PUBLISHED → SUPERSEDED; two-person publication; published versions immutable; includes `community-standards`, `community-participation-terms`, `business-services-agreement`, `terms-of-service` |
| Customer Community joining | Governed only by `community_terms_publications` + `community_terms_current` (privileged publisher, fail closed). `community-participation-terms` in the Legal Center is governance text and does **not** open joining (01F bridge) |
| Business Services Agreement | Accepted at business creation, recorded in `business_agreement_acceptances`, gate `BUSINESS_AGREEMENT_ENABLED`, not retroactive (01G) |
| Customer Terms/Privacy | `consent_grants` (01D) |
| Business posts | No terms check at post time (SCREEN-01A) |
| State | Community terms D1 to D5 open; all texts unapproved; migrations 0155 to 0159 not applied to shared databases |

### 5.2 Reconciliation decision (recommended)
1. The **Community Content Policy is published as the Legal Center document `community-standards`** (the same document the My Posts page already links to as "Community Standards"). Publication follows the existing two-person Legal Center path. It is **not** published into the customer Community terms authority and does not open joining.
2. The **author-responsibility and platform-rights clauses** (policy Part D) are placed where counsel directs: recommended in the **Business Services Agreement** (the contract with the business) with a short pointer in Community Standards. Counsel decides.
3. **Acknowledgement record:** a new narrow `business_posting_acknowledgements` table, mirroring the 01G pattern (business, acknowledging user, exact `legal_document_versions` id, version number, language, content digest, time; idempotent per business and version; append-only). Rejected alternatives: writing to `consent_grants` (customer-level, wrong subject) and widening `business_agreement_acceptances` (changes an existing, accepted record shape). Option to generalize later is open.
4. **Validation (EL-06):** the eligibility function requires an acknowledgement for the **currently published** `community-standards` version (requested language, else English). A newer published version requires re-acknowledgement; "material change" classification is a counsel decision, default re-acknowledge on any new version until counsel rules.
5. **Enforcement stays disabled** until: Community Standards approved, counsel-reviewed, published; acknowledgement UI and record wired; the bridge status endpoint can report it. Until then `termsAcknowledgementRequired=false` and EL-06 is skipped, exactly as SCR-D8 requires. The skipped state is recorded in the decision snapshot so it is visible, never silent.
6. **Not retroactive by default:** existing businesses are asked at their next posting after activation; Owner confirms.
7. **Honesty of copy:** until the Community Standards are published, no screen may present them as accepted, in force or legally approved.

### 5.3 Conflicts and cautions
- The Owner's draft clause on reports and appeals cannot be shown before SCREEN-01F/01G exist.
- Translations of the policy, notices and acknowledgement UI are machine-assisted drafts until the Legal Center marks them approved per language.
- Community terms D1 to D5 (customer side) are independent of this decision and remain open.

## 6. Other documents to amend after ratification (list only)
`COMMUNITY_SCREEN_01_RECONCILIATION_AND_ROADMAP.md` (status), `NETWORK_00_MODERATION_AND_GOVERNANCE.md`, `NETWORK_01_OFFICIAL_PUBLISHING_FOUNDATION.md`, `ECHO_GRID_NETWORK_ARCHITECTURE_AMENDMENT_V1_PROPOSED.md`, `BDPN_01_INTERIM_CONTENT_POLICY_DRAFT.md` (cross-reference), `FOLLOW_UP_SCHEDULE.md`. **User-facing copy** that states "Every post is reviewed by Tentaship before it can appear" (My Posts introduction, checklist footnote and verdict text) becomes inaccurate once direct publication is active and must be made conditional on the real path in SCREEN-01E.

## 7. Risks
Moving authority into a trigger must be proven against direct SQL, replay, races and bundle swaps; removing universal pre-moderation raises exposure to harmful posts (mitigated by narrow eligibility, risk routing, reports, suspension, appeals, sampling and a pilot allow-list); legal duties of the platform are not removed by author responsibility.

## 8. Assumptions
The `business_verifications` table is the identity source (application to each shared database is UNKNOWN and must be verified); Legal Center slugs and acceptance patterns are as read from the repository on 2026-12-11.

## 9. Owner ratification record (to be completed by the Owner)
| Amendment | Ratified | Date | Conditions |
|---|---|---|---|
| 2.1 N-03 | not yet | | |
| 2.2 D-14 | not yet | | |
| 2.3 NETWORK-00 §2 | not yet | | |
| 2.4 to 2.6 | not yet | | |
| 3 Trigger authority change (build only; activation separate) | not yet | | |
| 5.2 Terms reconciliation | not yet | | |

## 10. Changelog
- 2026-12-11: created (SCREEN-01D).
