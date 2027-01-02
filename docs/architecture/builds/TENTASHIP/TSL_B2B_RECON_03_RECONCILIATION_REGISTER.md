# TSL-B2B-RECON-03: Business Network reconciliation register

Date 2027-01-02. Main at `4fb5c764` (merge of PR 1099) when inspected. Status words are strict. "Operational" means proven by runtime evidence on a running environment: none of the B2B features below has that evidence yet, because no participating business exists on staging or production. Evidence sources: repository at `main`, GitHub PRs and workflow runs, read-only SQL on the staging (`lucky-glitter-47218268`) and production (`divine-voice-54333763`) Neon databases. Nothing was written to any shared database, deployed or activated.

## 1. What was reconciled
- B2B-EXT (01-12), B2B-REL (REL-02 preflight, REL-04 release validation), B2B-ACTIVATION-01 (PR 928), TSL-UX-B2B-R01A (PR 1099): all merged; every B2B branch (`b2b-activation-01`, `b2b-ext-*`, `b2b-prod-permission-reconciliation`, `b2b-unread-gate`, `legal-center-01g-business-b2b`) has a merged PR; none is unmerged.
- "B2B-FINAL": no document, branch or PR carries that name in this repository. The closing records are B2B-EXT-10 to 12 (PRs 1000 to 1005) and the tracker; reported as not found rather than assumed.
- UWS-05: not previously in the repository; now defined in `CLAUDE.md`.
- Approved R01B to R01H roadmap: the PDF is the contract; R01A delivered; R01B to R01H not started (section 6).

## 2. Runtime facts (read-only, 2027-01-02)
| Fact | Staging | Production |
|---|---|---|
| Migration ledger | 217 (0000 to 0216) | 216 (0216 not applied, Owner gate) |
| B2B permissions / grants | 3 keys, 90 grants | 3 keys |
| Active terms version | 0 (0 versions) | 0 |
| Participations, verifications, listings, inquiries, partnerships | 0, 0, 0, 0, 0 | 0 participations, 0 verifications, 0 listings |
| Businesses | 10 | 4 |
| `B2B_CATALOGUE_ENABLED`, `B2B_INQUIRIES_ENABLED` | "true" in `[env.staging.vars]` only | absent (off) |
| `B2B_TERMS_ACTIVATION_ENABLED` | absent (off): terms cannot be activated | absent |
| `B2B_RESEARCH_PUBLICATION_ENABLED` | "true" but fail-closed (group size and disclosure policy unset) | same |
| Last `deploy-staging` | run 53084966629 at `45638c14`, 2027-01-01 03:54 UTC | n/a |

## 3. Classification of existing B2B functionality
| Feature | Classification | Evidence |
|---|---|---|
| Schema, permission catalogue, role grants (migrations 0150-0152, RBAC fixes) | Implemented and operational (schema, grants) | Staging ledger 217, 3 keys and 90 grants; production 3 keys. Read-only SQL above. |
| Participation terms lifecycle (draft, independent review, digest-confirmed activation) and Platform Console terms/enrollment screens | Implemented but not activated | `apps/api/src/b2b/b2b-participation.service.ts`, PR 928, `platform/business-network/terms|enrollments`. Control `B2B_TERMS_ACTIVATION_ENABLED` absent on staging: route answers 404. 0 terms versions. Text is draft v0.2 with 10 open Owner/counsel decisions. |
| Business verification gate | Implemented but not validated | `b2b-verification.ts`; 0 verifications on either environment. |
| Participation acceptance and enrollment | Implemented but not validated | Action `acceptB2bParticipationTermsAction` (now on `/settings`), 0 participations. Needs an active terms version first. |
| Directory (BDPN), partnership requests, partnerships, proposals, messages, notifications, partner-marketing preference | Implemented, deployed to staging, not validated | Services under `apps/api/src/b2b/`; deployed at `45638c14`; 0 rows; integration suites (B2B-EXT-10, real Postgres) passed in CI on 2026-12-20. |
| Research invitations and responses | Implemented, deployed, not activated for publication | Publication fail-closed until group size and disclosure policy are set (Owner decision). |
| Commercial catalogue (profile, listings, review, search) and contacts | Implemented, deployed to staging, not validated | Flag true on staging; 0 listings; needs enrolment, verification, paid plan (fail-closed entitlement). |
| Commercial inquiries and inbox | Implemented, deployed to staging, not validated | Flag true on staging; 0 inquiries. Thread sender privacy code (PR 1003) deployed at `45638c14`. |
| Platform moderation (participation, partnership, catalogue review, reports) | Implemented, deployed, not validated | `platform/business-network/*`; no enrolled business to moderate. |
| Business Network workspace (R01A: eight routes, panel, drawer) | Implemented, CI verified, merged; NOT deployed | PR 1099 merged 2027-01-01 13:24 UTC, after the last staging deploy. Local browser evidence only. |
| Authenticated staging navigation latency | Not validated (blocked: no approved account) | - |
| Partner campaigns, credit transfers, settlement, billing changes | Not implemented (by design, prohibited) | Tracker B2B-08. |
| Broader B2B category taxonomy | Not implemented | Needs an Owner decision and a migration (ACTIVATION-01 01E). |

## 4. Exact blockers to operational status (all are Owner or environment gates)
1. R01A is not on staging: needs the Owner's `deploy-staging` instruction (expected commit = main at deploy time) and the environment approval.
2. Terms cannot be activated on staging: `B2B_TERMS_ACTIVATION_ENABLED` is not set. Owner decision to set it in `[env.staging.vars]` only, then merge and deploy.
3. No approved terms text: v0.2 has 10 open decisions (Owner and counsel).
4. No verified, enrolled, paid synthetic businesses: creation needs mailbox-verified sign-ups and a platform admin session (assistant cannot; Owner runbook in `B2B_EXT_12_STAGING_READINESS.md` section 7). No direct SQL seeding is permitted.
5. Commercial entitlement: plan and trial rules are unchanged and fail closed; no billing or pricing change was made.
6. Production: controls off, 0216 not applied, no terms; nothing here touches it.
No migration is required for any of the above.

## 5. Corrections made in this change (web only, no API, no migration)
| Defect found | Correction |
|---|---|
| No submit control prevented duplicate submission in any B2B form (partnership requests use a fresh idempotency key per submission) | Shared `components/ui/submit-button.tsx` (disabled and `aria-busy` while running) used by every B2B server-action form |
| Destructive one-click actions (terminate partnership, decline, reject, cancel, withdraw proposal or research response, close inquiry, block business) | REVIEW step: confirmation through `SubmitButton` `confirmMessage` (`b2b.nav.confirm`, 16 locales; 12 drafts unreviewed) |
| Partnership request success returned to Discover, where the new request is not listed | Redirects to Partnerships (`?updated=1`) |
| Partnership detail back link went to Discover; My Listings back link went to Discover | Return to Partnerships and to Network Settings |
| Settings link used a scroll anchor (`#commercial-profile`), against the route-per-destination rule | Anchor removed |
| Materials & Procurement and Inquiries 404 for a business that is not enrolled (fixed in R01A) | Unchanged: explanatory state with link to Network Settings |

## 6. Remaining roadmap (not started; each needs authorisation)
R01B Discover and listings (richer discovery, tabs beyond the existing catalogue search); R01C participation terms and one-time consent flow (existing acceptance action reused, no second consent system); R01D materials and procurement requests; R01E inquiries and partnerships workflow depth; R01F network settings hub (Network Visibility, Notification Preferences, Privacy & Permissions, Products & Services); R01G overview and notifications; R01H consolidated performance and staging acceptance.

## 7. UWS-05 compliance of existing workflows
| Workflow | START | INPUT | REVIEW | EXECUTE | FINISH / RETURN | State |
|---|---|---|---|---|---|---|
| Accept participation terms | Settings | consent checkbox | terms shown with version | server action | Settings with receipt | Compliant (R01C will refine) |
| Request partnership | business profile | reason | none (low risk) | single-submit, idempotent | Partnerships list with notice | Corrected |
| Accept/decline/cancel request | Partnerships | none | confirm (decline, reject, cancel) | single-submit | Partnerships with notice | Corrected |
| Terminate partnership | Partnerships | none | confirm | single-submit | Partnerships with notice | Corrected |
| Proposals, messages, marketing preference | partnership detail | form | confirm on withdraw/decline | single-submit | same page with notice | Corrected |
| Inquiry start, reply, close, block, report | listing / inquiry | form | confirm on close and block | single-submit | thread or inbox with notice | Corrected |
| Catalogue profile and listing save, submit, withdraw | My Listings | form | none | single-submit | My Listings with notice | Compliant except listing withdraw confirm (R01B) |
| Research preference and responses | Collaboration | form | confirm on withdraw | single-submit | Collaboration with notice | Corrected |
| Mark notification read | Notifications | none | none | single-submit | Notifications with notice | Compliant |
| Report business or item | profile / thread | reason | none | single-submit | page with notice | Compliant |
| Platform console terms, enrollment, moderation | console | forms | digest confirmation | governed | console with notice | Not re-audited here (platform scope) |
Workflows outside the Business Network (Loyalty, Community, Marketing, Surveys, Billing) were not audited in this block.

## 8. Owner decisions and approval gates
D-A deploy R01A to staging; D-B set `B2B_TERMS_ACTIVATION_ENABLED` on staging only; D-C approve terms text (10 open items); D-D create two mailbox-verified synthetic businesses and enrol them (Owner runbook); D-E research group size and disclosure policy; D-F B2B category taxonomy (migration gate); D-G production 0216 and every production step (unchanged gates); D-H authorise R01B. Financial, migration, deployment and institutional gates were not crossed.
