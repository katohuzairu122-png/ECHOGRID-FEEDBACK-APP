# D12-MASTER-R02: executable programme transitions, recovery record and open scope

Status words are strict: implemented, tested, CI verified, merged, deployed, activated, accepted. Nothing here is merged, deployed, activated or accepted unless stated.

## 1. Recovered starting point (2026-12-27)

- `main` was `6516922` (merge of PR #1075). PRs #1074 (Starter guided creation), #1075 (R01 first slice) and #1076 (RELINK-PERF-05 test retest) are all merged; hosted CI on every recent `main` commit is green. No open pull requests.
- No unmerged D12 work exists on GitHub: `claude/d12-starter-loyalty` and `chatgpt/d12-starter-integrity` are fully merged. The only branches ahead of `main` are old notification and partner branches that are hundreds of commits behind and unrelated.
- Migration ledger, verified on a fresh PostgreSQL 16 (all 213 files applied, ledger 213 rows, `db:check` drift guard OK): `0209` guided_task_reminder_states, `0210` feedback_form_drafts, `0211` reminders/feedback extension (no new table), `0212` loyalty_starter_drafts. `drizzle/meta/_journal.json` lists 213 entries ending at 0212. This proves the files, not any hosted database: the actual staging or production ledger was NOT read (no database credential in this session).
- R01 stopped at pure assessments: `assessTransition` and `assessCombination` documented the rules but nothing executed a transition.

## 2. R03 — executable transition runtime (implemented, tested locally)

No schema change and no migration: the runtime sits on the existing transactional `LoyaltyProgramService.activate` (now split so its body can run inside a caller's transaction, behaviour unchanged) and the existing `loyalty_program_events` audit table.

- `POST /loyalty/programmes/:id/transition/preview`: Owner-only (service-level check on top of the route permission). Read-only. Returns the impact (outstanding points, members with a balance, earned unredeemed entitlements, unconfirmed redemptions, current and target programme and version), eligibility reasons, the transition assessment, and an `impactDigest` (SHA-256 of the canonical impact).
- `POST /loyalty/programmes/:id/transition`: body `{ idempotencyKey, ownerAcknowledged, impactDigest }` (strict). One transaction under the per-business advisory lock: Owner check; idempotent replay by key; explicit acknowledgement; eligibility (an active programme must exist, the target is validated or paused, not already active, type available); impact recomputed under the lock and compared with the digest (`TRANSITION_IMPACT_CHANGED` if anything moved); `assessTransition` (`TRANSITION_BLOCKED`); then the ordinary activation, which pauses the old programme, freezes (never converts) its progress, activates the target and writes `switched_from` and `switched_to` events. The transition key, digest and counts are recorded in the `switched_to` event metadata.
- Balances, earned entitlements, unconfirmed redemptions and history are never modified. A cross-family switch while points, entitlements or redemptions are outstanding stays refused (`CONVERSION_POLICY_NOT_AUTHORISED`): no financial conversion policy is invented. Within one family (for example points to points) balances carry over because nothing is converted.
- A Starter draft still needs the Starter cost-acceptance gate (`STARTER_COST_ACCEPTANCE_REQUIRED`); the transition cannot bypass it.
- Failure recovery: any failure rolls the whole transaction back; the previous programme stays active, no event is written and the idempotency key is not consumed, so the Owner can repair and retry.
- Evidence: `test/integration/loyalty-transition.integration.test.ts` (7 tests on PostgreSQL 16): authorization and tenant isolation, cross-family block with a pending reward, same-family switch preserving the reward, acknowledgement, invalid and reused keys, replay without a second event, balance preservation, stale-preview rejection, rollback and retry, and a two-connection race. Mutation-checked (digest check and policy block disabled in turn: the suite fails). Unit tests for the pure contract in `loyalty-transitions.test.ts`.
- Not done: no web screen for the preview and acknowledgement yet (API only); notification of members is not part of the runtime (no new communication was authorised).

## 3. Owner gates and decisions that remain

- Applying 0209-0212 to any hosted database, with runtime-role grants, through the governed workflow. Merge, deployment and activation. R2 provisioning for logo storage.
- Referral, Cashback, Subscription and Coalition: each needs its own migration, ledger, fraud or liability rules and Owner-approved caps or payment infrastructure. They stay gated architecture; nothing was enabled.
- Business-level appearance beyond the preset logo and colour key (PROF-01 `business_appearance`) needs a new migration: not authorised in this slice.
- Native translation review, legal review (D6, D13), hosted WebKit/macOS run, Owner conversion policy for any cross-family obligation.

## D12-TRANSITION-RECONCILIATION-R01 (canonical architecture)

- **One engine.** `LoyaltyProgramService.executeTransition` (routes `POST /loyalty/programmes/:id/transition/preview` and `/transition`). The parallel `/loyalty-transitions` service from PR 1078 is deleted; no second path can execute a transition. State machine: the existing programme lifecycle (validated -> active, previous active -> inactive, progress frozen), recorded as `switched_to` events with the transition key.
- **Authorization.** Route gate `rewards:manage` + business-wide access, then Owner-only inside the service (also for the step-up proof). Cashier, customer, manager and other-tenant callers are refused (tests: `test/integration/loyalty-families-http.integration.test.ts`).
- **Step-up.** `POST /loyalty/transition-reauth` (password, rate limited) returns a 5-minute proof bound to user and business with its own type; execution without it answers 403 `REAUTH_REQUIRED`. Honest scope: no staff TOTP/second factor exists in the platform, so this is a fresh-password step-up; a real MFA factor remains an Owner decision and a separate build.
- **Idempotency and concurrency.** Per-business advisory lock, idempotency key stored in the event metadata, digest and acknowledgement verified under the lock; a concurrent duplicate replays.
- **Liability reconciliation.** Totals (points, accounts, entitlement rows) are read before and after the activation inside the transaction; any unexplained difference throws `TRANSITION_LIABILITY_MISMATCH` and the whole transaction rolls back. The result carries the reconciliation figures.
- **Recovery.** Atomic rollback on failure; a completed transition is reversed only by a new, previewed, acknowledged transition back (no data was converted, so nothing needs restoring).
- **Control.** `LOYALTY_TRANSITIONS_ENABLED` (exact "true"), not declared in `wrangler.toml`.
- **Migration.** `loyalty_transition_runs` (0213) is unnecessary. 0213 stays untouched because it is applied to staging; migration 0214 drops the table and is not applied.
