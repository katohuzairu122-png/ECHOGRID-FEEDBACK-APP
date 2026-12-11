# Business Direct-Publication Eligibility Specification — version eligibility-1.0.0-draft.1

**Status: SPECIFICATION ONLY (SCREEN-01D). Nothing here is implemented, migrated, activated or approved.** All numeric thresholds are **PROPOSED DEFAULTS for Owner decision**, not rulings. The direct-publication path itself is SCREEN-01E and needs separate authorization. Not legal advice.

Inputs: Owner rulings SCR-D1, D2, D3, D4, D8 (`COMMUNITY_SCREEN_01_OWNER_DECISION_RECORD.md`); 01B checker (`COMMUNITY_SCREEN_01B_CHECKER_AND_POLICY_TABLES.md`); policy `COMMUNITY_CONTENT_POLICY_V1_DRAFT.md`.

## 1. Purpose and principles
Define, as a pure deterministic function, when a business post may become visible without a human approving that exact revision beforehand.
1. **Server-authoritative.** The browser never supplies a verdict or a fact. The API recomputes everything from stored records, in the publication transaction.
2. **Fail closed.** Any unknown, missing, stale or unreadable fact means "not eligible"; the post goes to human review. Nothing ever publishes because something could not be checked.
3. **Narrow.** Only a clean, low-risk text post from an eligible business can publish directly. Everything else keeps today's path: submit, human review, publish.
4. **Additive.** Human approval stays valid. Existing triggers are not bypassed: the database accepts a second, explicit evidence path (SCREEN-01E, see amendment proposal §3) and still refuses everything else.
5. **Reproducible.** Same inputs plus same bundle produce the same verdict (section 7).
6. **Models only escalate.** A model-based assessment may move a post to review but can never authorize publication or impose a final rejection (SCR-D2). No model is used in 01E.

## 2. Eligibility conditions (all must hold)
| ID | Condition | Source of truth today | Gap |
|---|---|---|---|
| EL-01 | Business account active (`businesses.status = 'active'`) | `businesses` table; enforced by the existing go-live trigger | none |
| EL-02 | Business profile published (not draft, in review, rejected or suspended) | `business_public_profiles` state; existing trigger | none |
| EL-03 | **Verified business identity**: verification state `verified` and not past its expiry | `business_verifications.state`, `expires_at` (OD-33, migration 0135) | Whether 0135 is applied in each shared environment is **UNKNOWN**; the reader must treat "table absent or no row" as not verified |
| EL-04 | **No active suspension** at any level: business status not suspended; profile not suspended; verification not `restricted` or `revoked`; no active publishing suspension (L2) | `businesses.status`, profile state, verification state; L2 needs the new enforcement ledger | New ledger (EL-05) |
| EL-05 | **No disqualifying recent enforcement** under section 4 (level L1 or higher is not active) | none (rejections are on revisions; post suspension keeps only the latest state; history is in `audit_log`, unsuitable as a decision input) | **New append-only enforcement ledger** (`community_enforcement_actions`, SCREEN-01E/01F) |
| EL-06 | **Community terms acknowledged** for the current published Community Standards version (SCR-D8) | none for businesses | New acknowledgement record (amendment proposal §5). **Enforcement stays disabled** (`termsAcknowledgementRequired=false` in the built-in policy) until the terms are legally reviewed, approved, published and wired to the consent workflow |
| EL-07 | Content clean: screening verdict `eligible` (all ten checks passed, none `review_required`, none `checking`) | 01B checker | none |
| EL-08 | Text-only post and risk tier `low` (no restricted subject RT-01 to RT-12, no picture, language covered) | 01B partly; risk tiers new | Tier rules and wording lists extended in 01E |
| EL-09 | Within the direct-publication volume limit (section 5) | 24-hour post counter exists | direct-publication limit new |
| EL-10 | Not a resubmission after a rejection of the same post (RT-12) | revisions table | rule new |
| EL-11 | Active publication policy bundle exists, its control is on, and the bundle's approval and counsel references are recorded | new bundle record | new |
| EL-12 | The decision is bound to this exact revision digest and bundle version and is made at publication time | 01B digest binding | new publish path |

A pilot allow-list of businesses (same pattern as the existing pilot-eligibility control) is **recommended as a release gate, not a policy rule**: the first activation covers named businesses only. Owner decision.

## 3. Unknown and failure handling (fail closed)
| Situation | Result | Never |
|---|---|---|
| A fact cannot be read (database error, timeout, missing table or row) | `route_to_review`, reason `facts_unknown` | publish |
| Verification table absent or no row | not eligible (EL-03), `route_to_review` | assume verified |
| Policy bundle unreadable, inactive or its control off | `route_to_review`, reason `policy_inactive` | fall back to a looser rule set |
| Checker returns `checking` | `route_to_review` | treat as eligible |
| Terms record not found (once enforcement is on) | `route_to_review`, reason `terms_not_acknowledged` | publish |
| Concurrent submission or replay | the unique key (revision, digest, bundle) makes the decision idempotent; a second publish is a no-op | double publish |

`route_to_review` is today's submit path: the revision becomes `submitted` and enters the human queue with its reasons attached. It is not a rejection and carries no penalty.

## 4. Clean-enforcement-history rule (PROPOSED DEFAULTS, SCR-D4)
Enforcement events are rows in the ledger; points and expiry are computed, never stored as mutable counters, so a replay gives the same answer.

| Event | Points | Counts for |
|---|---|---|
| Pre-publication rejection of a submitted revision (any reason code) | 1 | 30 days |
| Removal or suspension of a published post, severity S3 | 1 | 90 days |
| Removal or suspension, severity S2 | 2 | 180 days |
| Removal or suspension, severity S1 | disqualifying | 365 days and until explicit reinstatement |
| Event voided on appeal | 0 | recorded, never deleted |

| Level | Meaning | Trigger (proposed) | Effect |
|---|---|---|---|
| L0 | Eligible | none of the below | direct publication possible |
| L1 | Direct publication disqualified | active points ≥ 3, or any S1 event, or a 30-day cool-off after L2 | every post goes to human review; authoring unaffected |
| L2 | Publishing suspended | confirmed S1; or active points ≥ 6; or two S2 removals within 90 days | business cannot submit Community posts; duration 30 days (first), 90 days (repeat within 365 days) |
| L3 | Account-level action | repeated or severe L2 outcomes | decided by a platform administrator under account governance (NETWORK-00 G-5); outside this specification |

Rules: (a) only ledger events with a policy-coded reason count; format corrections (Part A) never count; (b) L1 ends automatically when active points fall below 3 **and** 14 clean days have passed since the last counted event; (c) any S1 event requires explicit reinstatement by an administrator other than the decider; (d) L2 ends on its end date and is followed by L1 for at least 30 days; (e) thresholds, windows and durations are loaded from the eligibility-rules version, never hard-coded in the publish path; (f) the effect of an appeal is in section 9 of the matrix companion. **Owner to confirm or replace every number.**

## 5. Volume limits for direct publication (PROPOSED DEFAULTS)
At most 2 directly published posts per rolling 24 hours and 7 per rolling 7 days per business. A further post inside the window goes to human review (no correction, no penalty). The existing daily creation cap is unchanged.

## 6. Verdicts and outcomes
Screening verdict (existing): `checking`, `correction_required`, `review_required`, `eligible`. Publication outcome (new, computed server-side only):

| Outcome | Condition | Result |
|---|---|---|
| `correction_required` | any Part A requirement fails | business edits; no submission |
| `publish_direct` | EL-01 to EL-12 all hold and verdict `eligible` | post publishes; decision and evidence recorded in the same transaction |
| `route_to_review` | verdict `review_required`, or any eligibility condition fails or is unknown | revision `submitted`; queue entry with reasons |

Reason vocabulary for `route_to_review` (proposed, code-owned, stored as codes only): screening codes already defined plus `not_verified`, `verification_expired`, `enforcement_level_l1`, `publishing_suspended`, `terms_not_acknowledged`, `direct_limit_reached`, `resubmission_after_rejection`, `restricted_subject`, `picture_attached`, `language_not_covered`, `policy_inactive`, `facts_unknown`, `control_off`.

## 7. Policy versions, reproducibility and audit
- **Bundle:** `publication_policy_bundle` = content policy version + screening rule-set version (target `csp-1.0.0`, replacing `builtin-provisional-1`) + eligibility-rules version (this document) + content hash + Owner approval ref + counsel review ref + activation evidence. Immutable once active; one active bundle; never deleted.
- **Pure function:** `evaluatePublication(content, facts, bundle, evaluatedAt) → outcome, reasons`. The clock is an explicit input; windows are computed relative to it. No randomness, no model call, no network call.
- **Facts snapshot:** each decision stores the boolean or enumerated value of each fact it used (EL-01 to EL-12), the ledger event ids counted, the bundle version and a hash of the snapshot. It stores no post text and no personal data.
- **Replay:** given the stored snapshot, bundle and digest, re-evaluation must return the same outcome. A replay test is an acceptance criterion; a mismatch is a defect and raises an alert.
- **Audit:** every decision, every moderator action and every enforcement event records actor (or `system`), action, entity, bundle version, reason codes and time in `audit_log` and the decision tables. Decisions are append-only. Retention periods are **[counsel / Owner]**.
- **Change control:** a lexicon, threshold or window change is a new version and bundle; it applies only to decisions made after activation and never rewrites history.

## 8. Targeted human review (how flagged posts enter review)
| Source | Entry | Priority (internal) |
|---|---|---|
| Screening `review_required` or any failed eligibility condition | revision `submitted` through the existing queue, reasons attached | normal |
| Restricted subject RT-01 to RT-12 | same | normal; RT-05 and RT-02 raised |
| Prohibited-wording rule match (PC-01 to PC-05 hint) | same | high |
| Report on a published post (SCREEN-01F) | report queue item linked to the post; re-screening run with the current bundle | by reported category |
| Re-screening after a policy bundle change (sampled or by category) | review item | normal |
| Quality sampling of directly published posts (proposed rate for Owner; suggest start high, e.g. 10% of the first 200 posts, then reduce) | review item flagged `sample` | low |
| Model assessment (future, SCR-D9) | may only add a review item | per tier |

Reviewers use the existing permission `network:moderate`, are never the author, and record a reason code from the code-owned list. A reviewer may approve a flagged post (publishes through the existing two-evidence path), reject it, or suspend a published one. Internal response targets are set by the Owner (SCR-D7) and are **never promised publicly** (NETWORK-00 D-15).

## 9. Terms acknowledgement (SCR-D8) in the eligibility function
EL-06 is evaluated against the **current published** Community Standards version (Legal Center slug `community-standards`, GLOBAL, requested language else English). It is skipped while `termsAcknowledgementRequired` is false. Design, ledger choice and Legal Center reconciliation are in the amendment proposal §5.

## 10. Tests required (see dependencies document for the full matrix)
Determinism and replay; each EL condition failing alone; unknown fact handling; boundary values for every threshold and window; direct SQL and forged-verdict bypass; idempotency and concurrency; cross-tenant isolation; policy bundle swap mid-flight; control off.

## 11. Assumptions, risks, open points
- Numbers in section 4 and 5 are unvalidated judgments chosen to be strict early and relaxable later. Strictness at launch is intentional: loosening is safe, tightening after harm is not.
- The enforcement ledger is a new write path with its own authorization and audit needs; it is the largest dependency.
- Verified identity depends on platform staff verifying businesses; if few businesses are verified, few posts qualify. That is a business decision, not a defect.
- Open for Owner: all thresholds, durations, caps, the pilot allow-list, the sampling rate, whether RT-06 may ever publish directly.

## 12. Changelog
- 2026-12-11: eligibility-1.0.0-draft.1 created (SCREEN-01D). Not approved.
