# SCREEN-01D — Policy package index, dependencies, acceptance criteria and approvals register

**Status: DECISION-READY POLICY PACKAGE (documentation only). Nothing here is implemented, approved, merged, deployed or activated.** Prepared 2026-12-11 under the Owner directive "COMMUNITY SCREENING POLICY FINALIZATION". SCREEN-01E is **not** started. Not legal advice.

## 1. Package contents
| # | Deliverable | File |
|---|---|---|
| 1 | Versioned Community Content Policy (1.0.0-draft.1) | `COMMUNITY_CONTENT_POLICY_V1_DRAFT.md` |
| 2 | Business Direct-Publication Eligibility Specification (eligibility-1.0.0-draft.1) | `COMMUNITY_DIRECT_PUBLICATION_ELIGIBILITY_SPEC.md` |
| 3 | Enforcement and Appeals Matrix (1.0.0-draft.1) | `COMMUNITY_ENFORCEMENT_AND_APPEALS_MATRIX.md` |
| 4 | Architecture amendment proposal (N-03, D-14, NETWORK-00, trigger authority, terms reconciliation) | `COMMUNITY_SCREEN_01D_ARCHITECTURE_AMENDMENT_PROPOSAL.md` |
| 5 | This document: dependencies, acceptance criteria, approvals | `COMMUNITY_SCREEN_01D_DEPENDENCIES_AND_ACCEPTANCE.md` |

## 2. Directive coverage
| Directive item | Where |
|---|---|
| 1 Reconcile SCR-D1/D2/D3/D4/D8 with the Community architecture | amendment proposal §2, §3, §5; eligibility spec §1 |
| 2 Objective requirements and prohibited categories | policy Parts A, B, C |
| 3 Eligibility and clean-enforcement-history rules | eligibility spec §2, §4, §5 |
| 4 Deterministic verdicts, policy versions, audit | eligibility spec §6, §7; policy §2 |
| 5 Flagged posts into targeted human review | eligibility spec §8 |
| 6 Explicit author responsibility | policy Part D |
| 7 Tentaship authority to restrict or remove | policy Part D clause 2; matrix §4 |
| 8 Reports, notices, appeals, reinstatement | matrix §5 to §9 |
| 9 Reconcile Community terms acknowledgements with the Legal Center | amendment proposal §5 |
| 10 Exact N-03 and NETWORK-00 amendments | amendment proposal §2, §3 |

## 3. Findings that change the plan
1. **The "enforcement history" input does not exist.** Rejections sit on revisions; post suspension keeps only the latest state; `audit_log` is not a decision input. D4 needs a new append-only enforcement ledger. It is the largest dependency of SCREEN-01E.
2. **Verified identity has a source but an unknown deployment state.** `business_verifications` exists in the schema (migration 0135); whether it is applied in each shared database is UNKNOWN and must be confirmed read-only before 01E is designed against it.
3. **Reports and appeals promised by the policy do not exist** for business posts. Direct publication must not activate before SCREEN-01F and 01G exist and are tested, or the policy and the Owner's draft clause would promise things the platform cannot do.
4. **Current user-facing copy becomes untrue** once direct publication is on ("Every post is reviewed by Tentaship before it can appear", the checklist footnote, "Waiting for the platform's review"). 01E must make copy depend on the real outcome.
5. **Roadmap naming.** The 01A roadmap used "01D" for risk tiers, fail-safe and contextual assessment. The Owner's directive uses "SCREEN-01D" for this policy package. Owner naming prevails; the earlier engineering scope (risk-tier rules, fail-safe behaviour, escalation-only assessment) is carried into SCREEN-01E items E-3 and E-4 below so it is not lost.

## 4. Implementation dependencies (ordered)
| ID | Item | Block | Needs |
|---|---|---|---|
| D-A | Owner ratification of this package, thresholds and amendments | Owner | section 6 |
| D-B | Counsel review of policy, user-responsibility clause, notices, terms placement | Legal | section 7 |
| D-C | Read-only confirmation of `business_verifications` in each shared environment | engineering (read-only), Owner approves access | none |
| D-D | Community Standards drafted for the Legal Center, approved, published | Legal Center path | D-B |
| E-1 | Publication policy bundle table, bundle approval fields, active-bundle rule | SCREEN-01E | D-A |
| E-2 | Enforcement ledger and deterministic level computation | SCREEN-01E | D-A |
| E-3 | Risk-tier rules and extended wording lists (RT-01 to RT-12), language-coverage rule, fail-safe | SCREEN-01E | D-A |
| E-4 | `evaluatePublication` pure function, facts reader, decision record with snapshot | SCREEN-01E | E-1 to E-3 |
| E-5 | Publication service, idempotency, trigger change, independent control `COMMUNITY_DIRECT_PUBLICATION_ENABLED` (default off), rollback migration | SCREEN-01E | E-4, Owner ratification of §3 amendment |
| E-6 | Terms acknowledgement record and validator (SCR-D8), enforcement off | SCREEN-01E or its own block | D-D for activation only |
| E-7 | Copy and status messaging conditional on real outcome | SCREEN-01E | E-5 |
| F-1 | Reports on business posts, triage queue, reassessment, suspension, hide-pending-review | SCREEN-01F | E-2 |
| G-1 | Appeals, reviewer separation, notices, administrator console | SCREEN-01G | F-1 |
| H-1 | Browser and regression acceptance in a disposable environment | SCREEN-01H | all |
| ACT | Separate Owner instruction for shared migrations, deployment and activation | Owner | all above and sections 6 and 7 |

**Activation prerequisites (proposed gate):** E-1 to E-7, F-1, G-1, H-1 complete and tested; policy bundle approved and counsel-reviewed; Community Standards published; at least two named moderators and the operations minimums; pilot allow-list set; rollback tested; the Owner's separate written instruction.

## 5. Acceptance criteria (for the later blocks)
| ID | Criterion | Evidence |
|---|---|---|
| AC-01 | Every rule in policy Part A has a checker rule, a parity test against the server content rules, and an actionable correction | unit and parity tests |
| AC-02 | Each prohibited category and restricted subject maps to a code-owned reason code or risk-tier rule; a wording match routes to review and never rejects by itself | unit tests per category and language |
| AC-03 | `evaluatePublication` is pure: replaying any stored decision (snapshot, bundle, digest, `evaluatedAt`) returns the same outcome | replay test over a corpus |
| AC-04 | Each eligibility condition EL-01 to EL-12 failing alone yields `route_to_review` with its reason; unknown facts yield `route_to_review` | real-PostgreSQL integration |
| AC-05 | Threshold boundaries (points 2/3, 5/6, expiry edges, 14-day cool-off, volume limits) behave exactly as specified | boundary tests with an injected clock |
| AC-06 | Bypass attempts fail: forged client verdict, stale digest, wrong bundle, expired decision, direct SQL publication, replay, cross-tenant revision, control off, bundle swapped mid-flight | integration and trigger tests |
| AC-07 | Concurrent and replayed publication publishes once | race test |
| AC-08 | Human approval path is unchanged and official posts still require two approvers | existing tests plus new ones |
| AC-09 | Flagged posts reach the queue with reasons; reviewers cannot approve their own business's post; decisions carry a reason code | integration |
| AC-10 | Reports, notices, appeals follow the matrix, including reviewer separation and appeal effects on eligibility | integration and browser |
| AC-11 | Terms validation is skipped with a visible snapshot note while disabled, and fails closed when enabled without an acknowledgement | integration |
| AC-12 | Decision tables and the ledger are append-only; no post text is stored in them | schema and integration tests |
| AC-13 | Turning the control off closes the path immediately; existing posts unaffected; down-migration restores the approver-only rule | rollback rehearsal on a disposable database |
| AC-14 | Copy never claims review that did not happen, or legal approval that was not given; machine-assisted translations are labelled drafts | browser and i18n checks in Day, Night, RTL, mobile |
| AC-15 | Counsel and Owner approval references are recorded in the bundle before activation | bundle record |

## 6. Owner approvals still required
| ID | Decision | Recommendation |
|---|---|---|
| OA-1 | Confirm the decision record SCR-OWNER-2026-12-11 (PR 852) | confirm |
| OA-2 | Approve or amend the content policy categories, severities and restricted subjects | approve as the review baseline |
| OA-3 | Confirm or replace every number: points, windows, thresholds, L2 durations, volume limits (eligibility §4, §5) | adopt the strict defaults, relax with evidence |
| OA-4 | Ratify the N-03, D-14 and NETWORK-00 amendments and the trigger authority change (amendment proposal §9) | ratify for build only; activation stays separate |
| OA-5 | SCR-D5 pictures | always human review until picture screening exists |
| OA-6 | SCR-D6 auto-hide on reports | not at launch; human triage, hide-pending-review for urgent categories |
| OA-7 | SCR-D7 appeals: reviewer separation (proposed yes), deadline (30 days), internal time target | adopt; no public timeframe |
| OA-8 | SCR-D9 model assessment | defer; if ever, escalation only |
| OA-9 | Pilot allow-list of businesses and the post-publication sampling rate | pilot first; sample heavily at the start |
| OA-10 | Anonymous reporting, reporter outcome messaging, application to existing businesses of the acknowledgement | not anonymous; generic outcome; ask at next posting |
| OA-11 | Whether offers (RT-06) may ever publish directly | no, until offer terms can be machine-verified |
| OA-12 | Naming: SCREEN-01D = this package; earlier engineering scope moves to 01E | confirm |

## 7. Legal dependencies (qualified counsel; none answered here)
| ID | Question |
|---|---|
| L-1 | Review and finalize the Community Content Policy, including the definition and jurisdiction scope of each prohibited category and the PC-04 list |
| L-2 | Author-responsibility and platform-rights wording; placement (Business Services Agreement, Community Standards or both); limits of exclusion; confirmation that author responsibility does not remove Tentaship's own obligations |
| L-3 | Notice, takedown, statement-of-reasons and internal-complaint duties that may apply in each market served; what notices must contain and when |
| L-4 | Reporter communications and any duty to tell a reporter the outcome |
| L-5 | Advertising and promotion disclosure, offers, contests and giveaways (RT-06), endorsements and testimonials (RT-07) |
| L-6 | Intellectual-property complaints process |
| L-7 | Data protection: lawful basis, retention and access for the enforcement ledger, decisions, reports, appeals and notices; whether any content leaves the platform (model assessment) |
| L-8 | Which Community Standards changes are material for re-acknowledgement |
| L-9 | Approved translations per language; governing-language notice |
| L-10 | Community terms D1 to D5 (customer side), independent of this package |
| L-11 | Minimum age and child-safety obligations for content about or directed at minors (RT-05) |

## 8. Risks
- Heuristic screening is guidance, not certification; copy and policy say so.
- Weak identity verification coverage means few eligible businesses; that is a throughput issue, not a safety issue.
- New write paths (ledger, reports, appeals) add authorization and audit surface; each needs the runtime-role manifest and migration governance.
- Without a staffed moderation process, human review routes become a backlog; the operations minimums gate activation.
- Strict defaults may feel harsh to good-faith businesses; appeals and quick relaxation of numbers are the mitigation.

## 9. Assumptions and what was not verified
- Read from the repository on 2026-12-11: post schema and reason codes, 01B checker and built-in policy, NETWORK-00, N-03, Legal Center 01A to 01I documents, verification schema comment.
- Not verified: production or staging state of any migration (0135, 0155 to 0159); real moderation volumes; whether `business_verifications` rows exist for any business; any legal conclusion.
- No code, test, migration or configuration was changed by this block.

## 10. Recommended next step
Owner reviews the package and records the section 6 decisions; counsel starts the section 7 review. Then, on separate authorization, SCREEN-01E may begin with E-1 and E-2 (bundle and ledger) after the read-only check D-C. SCREEN-01E has **not** been started.

## 11. Changelog
- 2026-12-11: created (SCREEN-01D).
