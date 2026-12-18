# MASTER-10 — Governance and register clearance (CG-05)

Classification of every **unresolved or conditional family** found by scanning `FOLLOW_UP_SCHEDULE.md` (882 lines, 483 table rows) for open, blocked, NOT RUN, NOT STARTED, "Owner decision required" and "not authorised". **No row was deleted or rewritten**; this document adds a classification and the evidence for it. Closed rows keep their own strict status words (implemented, tested, CI verified, merged, deployed, activated, accepted); this block does not upgrade any of them.

Classes: **A** implemented and verified · **B** implemented, awaiting operational verification · **C** superseded by verified implementation · **D** excluded by Owner directive · **E** blocked by external dependency · **F** reserved for the Owner's final public-release signature · **G** not authorised (retained, no work).

| Item (register id) | Class | Evidence / reason |
|---|---|---|
| REL-0912-STALE (`deploy-staging.yml` cashier manifest grep) | **C** | The workflow now greps `"Tentaship Cashier"` (`.github/workflows/deploy-staging.yml`, verified on this branch); the open PR #824 fix is superseded. |
| LC-LAWYER (approved legal texts, approvals, effective dates) | **D** for provisional internal content (MASTER-03: 14 provisional documents, publication governed); **F** for final legal approval before public release | Owner directive MASTER-02/03; no legal terms invented. |
| Section 5 open Owner decisions (post moderation model, retention on deletion, allowances, plan placement, annual price, Stripe, switch-on timing) | **F** | Genuine commercial/legal rulings; only the Owner's signature closes them. Later rulings D1–D5 and SCR-D1..D8 closed their own subsets. |
| COM-LIVE-25b community erasure on account deletion | **F** | NOT STARTED, blocked on an Owner decision (privileged function change). |
| CP-03 recovery of a verified number owned elsewhere | **F** | Owner decision required; not implemented. |
| MEDIA-01-UNIFIED-GROUP2 / CUSTOMER / MODERATION; BP-FOLLOWUP-1/2 | **G** | "open, not authorised" in the register; no work started or implied. |
| MEDIA-01-RBAC-01-E; BP-06-7; REL-0161-13/14; WEB-03-2 (hosted CI, signed-in browser acceptance, staging rehearsal, production go/no-go) | **B** | Code implemented and tested; operational verification belongs to MASTER-11 (tests) and MASTER-12 (governed staging, Owner environment approvals). |
| REL-0161-9 runtime role NOLOGIN; Hyperdrive uses the database owner | **E** | Needs a credential and the `provision-runtime-role` governed workflow with Owner approval. |
| Screenshot malware scanner | **E** | No scanner service provisioned (external/paid); contract implemented, feature off (MASTER_05_SCREENSHOT_UI_AND_SCANNER.md). |
| `api.infini-cus.com` HTTP 525 | **D** | Not part of this architecture (MASTER-07); unrelated zone not touched. |
| Translation professional review | **D** | No longer a blocker by Owner directive; 12 locales remain AI_TRANSLATED. |
| Independent AI translation validation (I18N 02B) | **B** | Never run; no AI_VALIDATED record exists. Not claimed. |
| Dependency audit: 108 advisories (0 critical, 61 high); no `pnpm audit` CI step | technical debt, **B** | MASTER-07 cleared all criticals; remaining findings are triaged there; adding an audit gate is a recommended follow-up, not done. |
| Neon snapshot schedule absent | **E** | Owner-gated infrastructure change; 22 manual snapshots exist. |
| Migrations 0186-0193 pending on staging (at 0185) and production (at 0182) | **B** | Governed migration workflows only (MASTER-12). |
| Controls (activation matrix) | **A/B** | MASTER_06_FEATURE_ACTIVATION_MATRIX.md; QUALITY_ATTACHMENTS_ENABLED added as owner-approval control. |
| Final public-release signature | **F** | Reserved; not issued by this programme. |

## CLAUDE.md
Reconciled by reference only (`MASTER_10_GOVERNANCE_RECONCILIATION.md` linked from the standing rules). No standing rule was relaxed.

## Method and limits
Evidence is repository text plus the current branch's files; the classification of rows I did not individually re-open (closed rows with strict words) is inherited from the register. Anything not listed above and still marked open in the register stays open.
