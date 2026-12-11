# COMMUNITY-SCREEN-01B — Shared rules checker, policy and decision tables, server preview

**Status: IMPLEMENTED and TESTED locally (disposable PostgreSQL). Not merged, not deployed, not activated. Changes NO publication authority.** Follows `COMMUNITY_SCREEN_01_RECONCILIATION_AND_ROADMAP.md`. The checker is rule-based guidance, not legal, safety or compliance certification; its built-in rule set is PROVISIONAL until the Owner and counsel approve the post content policy (SCR-D3).

## 1. Purpose and scope
Provide the foundation for the live Community Rules Checker: one deterministic module shared by browser and server, versioned policy and append-only decision tables, and two server routes behind their own default-off control. Out of scope (later blocks): the My Posts interface (01C), contextual assessment (01D), direct publication (01E), reports/reassessment (01F), appeals and the administrator console (01G).

## 2. Components
| Component | Location | Notes |
|---|---|---|
| Shared checker | `packages/shared-types/src/community-screening.ts` | Pure, no I/O. `evaluateScreening(input, context, policy)`. Ten checks: body length, language and format, contact information, link, duplicate or spam, prohibited content, posting limit, business account, published profile, terms acknowledgement. Statuses `passed`, `needs_correction`, `checking`, `review_required`; verdict `checking`, `correction_required`, `review_required`, `eligible`; progress `passed/total` over applicable checks. |
| Server authority | `apps/api/src/network/community-screening.service.ts` | Builds the context from the database (business status, profile publication, published website host, recent posts, 24-hour count), loads the active policy, recomputes everything. |
| Routes | `network-business-post.routes.ts` | `POST /network/business-posts/screening/preview` (stateless, writes nothing) and `POST /network/business-posts/:handle/screening` (records an idempotent decision for the saved latest revision). Business-wide `network:post`, tenant-scoped, impersonation cannot record. |
| Control | `COMMUNITY_SCREENING_ENABLED` (exact `true`; absent everywhere; not in wrangler `[vars]`) | Closed = generic 404. Independent of publishing, distribution, images and the Feed. |
| Tables (migration 0159) | `community_screening_policies`, `community_screening_decisions` | Policies immutable except state and activation evidence, one active, never deleted. Decisions append-only; hold content digest, policy version, per-check status and reason codes only, never post text. |
| Runtime role | manifest | policies: SELECT; decisions: INSERT, SELECT. Generated SQL regenerated; drift check passes. |

## 3. Security and correctness properties
- The server never accepts a client verdict: the preview body is strict (no verdict or checks field) and every result is recomputed from the database.
- A missing server fact leaves a check at `checking` and the verdict at `checking`, never `eligible`. The recorded-decision path refuses to record a `checking` result (503).
- An active policy that cannot be read or validated fails closed with 503 `SCREENING_UNAVAILABLE`; it never falls back to a more lenient rule set.
- Wording rules and uncovered languages (Arabic has no lexicon yet) and any picture only escalate to `review_required`; nothing is rejected by wording alone.
- A decision is bound to the exact content digest and policy version; a draft edited in place gets a new decision. The idempotency key is (revision, content digest, policy version, result digest).
- Screening changes no post, revision or approval, and does not weaken the pre-moderation triggers (a direct-SQL go-live without an approver is still refused; tested).
- Objective rules mirror the publication rules; a parity test compares the checker with `normalizeNetworkContent` over a corpus so they cannot drift.

## 4. Known limits
- The lexicon is small, review-only and provisional; English, French and Spanish only. Arabic content is sent to review (coverage limited) by design.
- Preview is rate limited only by the global API limiter; a dedicated limiter is a 01C consideration once the interface debounces calls.
- Community terms acknowledgement is not applicable (policy flag off) until SCR-D8.
- An inactive business cannot reach these routes (tenant resolution refuses it first); the rule is covered at unit level.
- No interface, copy or translation is added in this block.

## 5. Tests (all local, disposable)
- Checker unit and parity tests: 37.
- Real PostgreSQL integration (`community-screening.integration.test.ts`): 10 — control closed by default, preview writes nothing, correctable violations, eligibility, bypass attempts (forged verdict, unauthenticated), idempotent decision bound to the revision without text, tenant isolation and impersonation, spam/duplicate/daily cap, high-risk escalation, policy immutability, append-only decisions and fail-closed policy.
- Existing runtime-role, customer-data inventory and business-post integration tests still pass.

## 6. Release control
Migration 0159 is additive and shared-database migration needs the Owner's explicit instruction. `COMMUNITY_SCREENING_ENABLED` stays unset. Rollback: leave the control off; the two tables can be dropped before any decision rows exist (append-only evidence thereafter).

## 7. Changelog
- 2026-12-10: SCREEN-01B created.
