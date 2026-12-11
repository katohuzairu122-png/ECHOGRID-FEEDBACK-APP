# Community Enforcement and Appeals Matrix — version 1.0.0-draft.1

**Status: SPECIFICATION ONLY (SCREEN-01D). Not implemented, not approved.** Today there are no reports on business posts and no appeals (SCREEN-01A §2, conflict C-5); this document defines what SCREEN-01F (reports, reassessment, suspension) and SCREEN-01G (appeals, administrator console) must build. Durations, deadlines and thresholds are **PROPOSED DEFAULTS for Owner decision**; legal duties are **[counsel]** items. Not legal advice.

Companions: `COMMUNITY_CONTENT_POLICY_V1_DRAFT.md` (rule ids, severities), `COMMUNITY_DIRECT_PUBLICATION_ELIGIBILITY_SPEC.md` (levels L0 to L3, points).

## 1. Purpose and scope
Define who may do what to a business post or a business's posting rights, what the business is told, how it can challenge the decision, and how it recovers. Applies to business Community posts only. Customer content is out of scope (not in v1).

## 2. Roles and separation of duties
| Role | May | May not |
|---|---|---|
| Business author (permission `network:post`) | draft, edit, submit, withdraw, receive notices, file an appeal for its own business | approve, reject, suspend, publish by hand, see who reported |
| Platform moderator (`network:moderate`, re-resolved per request) | approve, reject (with reason code), suspend, lift, remove, triage reports | approve a post of a business they belong to; decide an appeal against their own decision; see more than moderation needs |
| Appeal reviewer (a moderator or senior administrator) | uphold, overturn or modify | be the decider or the original approver of the contested action |
| Platform administrator | reinstate after S1, impose L2 or L3, change policy bundles (two-person for activation) | act without an audit record |
| Reporter (signed-in customer or business user) | report a post that is not their own | learn the outcome beyond a generic "reviewed" message; be named to the author |

Official posts remain two-person human approval and are untouched.

## 3. Severity (from the content policy)
S1: threats, hate or harassment, sexual content, illegal goods or services, fraud or scams. S2: impersonation, personal data, misleading claims, unsafe links. S3: competitor disparagement, spam or duplicates. Format corrections (CR-xx) are never enforcement.

## 4. Enforcement matrix
| # | Trigger | Who decides | Action | Business notice | Appeal | Effect on eligibility |
|---|---|---|---|---|---|---|
| 1 | Part A rule not met | system (preview) | correction required; nothing recorded against the business | in-page guidance | n/a | none |
| 2 | Verdict review_required or eligibility not met | system routes, moderator decides | post enters the queue; moderator approves or rejects | notice only on rejection | yes (rejection) | rejection = 1 point (30 days) |
| 3 | Reviewer approves flagged post | moderator | post publishes through the existing human-approval evidence | status change in My Posts | n/a | none |
| 4 | Report on a published post | moderator triage | re-screen with current bundle; dismiss, or go to 5 to 7 | none while open | n/a | none until a decision |
| 5 | Confirmed S3 breach in a published post | moderator | suspend or remove post | notice (section 6) | yes | 1 point (90 days) |
| 6 | Confirmed S2 breach | moderator | suspend or remove post | notice | yes | 2 points (180 days); two within 90 days triggers L2 |
| 7 | Confirmed S1 breach | moderator, second administrator confirms L2 | remove post at once; L1 immediately; L2 (publishing suspended) | notice with priority | yes, expedited internally | disqualifying 365 days; explicit reinstatement |
| 8 | Urgent risk (threat, scam in progress, unlawful content) | any moderator | **hide pending review** by suspending the post immediately; decision follows | notice after action | yes | none until confirmed |
| 9 | Valid legal notice or takedown request | administrator with counsel | act as the law requires **[counsel]** | notice where lawful | per law and matrix | per outcome |
| 10 | Points reach the L1 threshold | system (deterministic) | direct publication disqualified, posts go to review | notice that review is now required and why | yes (against underlying events) | L1 |
| 11 | Repeat or severe breaches | administrator | L2, then L3 account action under account governance | notice | yes | L2 or L3 |
| 12 | Bad-faith or abusive reporting | moderator | warn the reporter; repeated abuse may restrict reporting | notice to reporter | review by a second moderator | none for the business |

Automatic hiding of a post after N reports (G-1, SCR-D6) is **not** proposed for launch: reports go to human triage, urgent categories use row 8. Revisit after a pilot with real data.

## 5. Reporting
- Who: any signed-in customer; any business user for posts by other businesses. Not the author's own business. Anonymous reporting is not proposed for v1 **[Owner]**.
- Reasons (code-owned): spam, harassment, impersonation, misleading, illegal, personal data, unsafe link, other; each maps to policy categories.
- Controls: per-user rate limit; duplicate reports collapse; the reporter's identity is never shown to the author; reports store a reason code and optional short note, never a copy of the post text.
- Flow: report → triage queue (priority by category) → re-screen → decision (matrix rows 4 to 8) → reporter receives only a generic "reviewed" message **[counsel: whether a fuller outcome is owed]**.
- Needs: a new report subject for business posts (today's `one_subject` check excludes them).

## 6. Moderation notices (statement of reasons)
Sent to the business for: rejection, post suspension or removal, L1, L2, L3, appeal outcome, reinstatement. Channel: in-app plus the business's registered contact **[design in 01G; counsel to confirm]**. Content:
1. What was decided and when; which post (handle, date; not the full text).
2. The policy reference (`PC-xx`, `RT-xx`) and reason code, with a plain explanation.
3. Whether automated checks contributed and that a person made the decision.
4. The effect on the business (post state, L-level, end date, how it can recover).
5. How to appeal, the deadline and the reviewer separation.
6. Any information the law requires in that market **[counsel]**.

No notice reveals the reporter. Notices follow the language rules of the Legal Center (English governs; translations are drafts until approved).

## 7. Appeals (SCREEN-01G)
| Item | Proposal |
|---|---|
| Who may appeal | a user of the business with `network:post` (or the business owner) for decisions against that business |
| Appealable decisions | rejection, post suspension or removal, L1, L2, L3 |
| Deadline | 30 days from the notice **[Owner]** |
| How many | one appeal per decision; a new decision (for example, a changed outcome) can be appealed again |
| Reviewer | not the decider and not the original approver; for S1 and L2 a platform administrator |
| Content | reasons from the business, optional short text; no new evidence is required |
| Outcomes | upheld, overturned, or modified (for example, severity reduced); each with a written reason |
| Time | internal target only, set by the Owner (SCR-D7); **no timeframe promised publicly** (NETWORK-00 D-15) |
| Record | append-only appeal record linked to the decision; original decision is never edited |
| Resubmission | remains available: the business may correct and submit a new revision at any time (D-15) |

## 8. Reinstatement conditions
| From | To | Condition |
|---|---|---|
| L1 | L0 | active points < 3 **and** 14 days since the last counted event; automatic and deterministic |
| L2 | L1 | end date reached or appeal overturned; then L1 for at least 30 days |
| Any S1 consequence | L0 | explicit written reinstatement by a platform administrator who was not the decider, after review; minimum 365 days from the event |
| Removed post | live | only if an appeal overturns the decision, the post is within its expiry, and a fresh screening under the current bundle is clean; otherwise the business submits a new revision |
| L3 | account governance | outside this document |

## 9. Appeal effects on eligibility
| Moment | Effect |
|---|---|
| Appeal filed | The enforcement stays in force (safety first). L1 costs the business little (its posts are still reviewed and published), so no interim relief is needed. For L2 the appeal is expedited internally. |
| Overturned | The ledger event is marked voided (never deleted); points and levels are recomputed deterministically; the post may be restored as above; the business is told. |
| Modified | The original event is voided and a replacement event is recorded with the new severity. |
| Upheld | No change; the reason is given to the business. |
| No appeal filed | The decision stands; points expire on schedule. |

## 10. Abuse and safeguards
Moderator abuse: separation of duties, permission re-resolved per request, full audit, periodic review of overturn rates. Business gaming: near-duplicates and rapid resubmission are detected by the checker; entity changes (new business to escape L2) are an account-governance matter **[Owner]**. Retaliation: reporter identity never disclosed.

## 11. Audit
Every decision, notice, appeal and reinstatement is an `audit_log` entry and, for decisions, an append-only row carrying actor, bundle version, reason code, policy reference, previous state and new state. Retention periods **[counsel / Owner]**.

## 12. Operational minimums before activation (NETWORK-00 §6)
At least two named platform moderators, a visible queue with ages and an alert level, a written urgent-complaint and legal-notice path, a documented switch to turn direct publication off at once (the control), and reviewer guidance with examples.

## 13. Assumptions, risks, open points
- Points, windows and durations are untested judgments; they are strict on purpose and meant to be relaxed with evidence.
- Statements of reasons, internal complaint handling and notice-and-takedown duties may apply by market **[counsel]**; this matrix is a minimum, not a legal conclusion.
- Open for Owner: SCR-D6 (auto-hide), SCR-D7 (appeal model and any timeframe), reporting by anonymous users, reporter outcome messaging, appeal deadline, L2 durations.

## 14. Changelog
- 2026-12-11: 1.0.0-draft.1 created (SCREEN-01D). Not approved.
