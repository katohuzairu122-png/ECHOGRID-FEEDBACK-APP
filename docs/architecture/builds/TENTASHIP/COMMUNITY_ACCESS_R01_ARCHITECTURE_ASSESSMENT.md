# TSL-COMMUNITY-ACCESS-R01: architecture assessment (Step 2; no code changed, nothing deployed)

Date 2027-01-02. Read-only inspection of `main` at `a407e047`. Status words are strict. Directive: eligible paid businesses get self-service Community with immediate publication after automated validation, no B2B dependency, no parallel publishing system, customer privacy and institutional moderation retained.

## 1. The existing mechanism to reuse (no parallel system)
A direct-publication engine already exists (COMMUNITY-SCREEN-01E): `CommunityPublicationService.attempt` inside `NetworkBusinessPostService.submit` runs the screening (rules checker), computes the enforcement level from the append-only ledger, evaluates the pure rule `evaluatePublication` (`packages/shared-types/src/community-publication.ts`) and either publishes by rule (decision row in `community_publication_decisions`, append-only, migration 0160) or routes to a platform approver. The directive is mostly a re-parameterisation of this engine plus removal of specific prerequisites, not new publishing code.

## 2. Every dependency that currently stops an eligible paid business
| # | Restriction | Where | Effect today | Nature |
|---|---|---|---|---|
| 1 | Direct publication is closed | `COMMUNITY_DIRECT_PUBLICATION_ENABLED` absent from every `wrangler.toml` block (rule reason `control_off`) | Every post waits for a platform approver | Control (deployment gate) |
| 2 | No active publication policy bundle | `publication_policy_bundles` (rule reason `policy_inactive`); builtin parameters are marked proposed | Routed to review | Governance: an independently approved bundle is needed |
| 3 | Public profile must be PUBLISHED | `readEligibility` (`profile_published`), `submit`, `restore`; rule `profile_unpublished`; DB go-live trigger (migration 0091) "a business post needs a published profile and an active business"; FK `network_posts.business_id -> business_public_profiles` | A business with no approved public profile cannot submit at all | Application AND database guard: removing it needs a MIGRATION |
| 4 | Business verification | rule `not_verified`, `verification_expired` | Unverified businesses routed to review | Rule parameter |
| 5 | Pictures force review | rule `picture_attached` | Any post with media waits for an approver | Rule parameter (conflicts with "upload supported media and publish immediately") |
| 6 | Rate caps | `directPer24h` 2, `directPer7d` 7 | Third post in a day is routed to review | Safety control to retain; the numbers are a policy choice |
| 7 | Covered languages | `coveredLocales` en, fr, es | Arabic and others are routed to review | Rule parameter |
| 8 | Posting terms acknowledgement | `termsAcknowledgementRequired` false by default; `community_posting_terms` | Not blocking unless enabled | Retain off, or one-time acknowledgement |
| 9 | Paid plan | No paid-plan check exists for posting today (Community posting does not consult entitlements) | The directive adds one | New eligibility input: see decision C1 |
| 10 | Permission `network:post` and business-wide access | `requirePermission('network:post')`, `requireBusinessWideAccess` | Staff roles without the key cannot post | Authorisation: retained (directive keeps staff roles) |
| 11 | `NETWORK_BUSINESS_PUBLISHING_ENABLED` | `network-business-post.routes.ts` | Writes answer 404 when closed | Control (deployment gate) |
| 12 | Two-step editing window (24 hours) | `network-edit-window.ts` | Editing closes after the window; delete means archive | Existing lifecycle (OPS-COR-01B); directive asks edit/delete own posts |
| 13 | Restricted subjects | rule `restricted_subject`, `screening_review_required`, enforcement level L1+ | Routed to review | Safety: retain |

## 3. What can be done without a migration
Rows 1, 2, 4, 5, 6, 7, 8 are configuration and policy-bundle parameters (an independently approved bundle, then the control). Row 9 is a new server-side entitlement input that reuses `decideEntitlement` with a new gated feature key and plan mapping (no new table): needs decision C1. Row 10 stays.

## 4. What needs a migration (prepared as a file only, never applied without the Owner)
Row 3: replace the business go-live guard so a business post requires an ACTIVE business and (new) an eligible state, not a published public profile, and relax the foreign key dependency on `business_public_profiles` (the post must not publish the business into any directory; the feed shows a minimal author identity taken from the business record). This alters a database guard on the Community publication path and needs the Owner's approval and, in my recommendation, a Neon snapshot first. It is not written in this assessment; it will be prepared as a numbered file after the decisions below.

## 5. Customer privacy and tenant isolation (retained, to be proven by tests)
Community posts read no customer record. Tests to add with the implementation: the publish path selects no customer columns; feed and post payloads contain no customer email, phone or id; a business cannot read or act on another business's posts (tenant guard); Community access grants no Loyalty or CRM permission.

## 6. Decisions the Owner must make
- C1: which plans are "eligible active paid" (recommendation: the approved paid plans from `APPROVED_PLAN_ENTITLEMENTS` that already carry Growth-level features; a valid unexpired trial counts under the 2026-12-05 ruling; Free and expired do not). This is a commercial entitlement decision and is not changed without your word.
- C2: picture posts publish immediately (recommendation: yes, after the existing media validation and a reactive-moderation path; accept a higher abuse exposure).
- C3: rate caps (recommendation: keep 2 per day as a safety control for staging, raise later from evidence).
- C4: verification requirement for immediate publishing (recommendation: not required for Community; verification stays required for B2B).
- C5: subscription lifecycle (expiry, downgrade, cancellation): recommendation: new posting stops, existing posts stay published and are never deleted, restoration on renewal; edit of old posts follows the existing window. Suspended or enforcement-restricted businesses cannot post.
- C6: the migration in section 4 and the publication policy bundle approval.

## 7. Not done
No code, migration, control or bundle was changed. Interface work (Feed default, Create post, My posts, Saved, Notifications, Settings, contextual hamburger) is not started: it depends on the existing Community routes and the answers above.
