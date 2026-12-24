# HFR-11 Consolidated Historical Feature Reconciliation (register)

Source: the Owner's HFR-11 archive (START-HERE.md plus nine candidate packages HFR-02 to HFR-10; no HFR-01 package). The packages are small pure-policy helpers (about 76 KB in total, 40 files) with no database adapters, HTTP routes or finished UI, and their own notes say they were compiled against an older archive. They were treated as candidates and compared with `main` at `55b89e6f`, not overlaid. Latest Owner decisions in START-HERE supersede package text. Digital Commerce, Project Zero, ACG and JARVIS untouched; no Network Points introduced.

Status words are strict. Nothing here is CI verified, merged, deployed, activated or accepted unless a row says so.

## Integrated in this block

| Ref | Change | Evidence | Status |
|---|---|---|---|
| HFR-09B/E | `apps/web/src/lib/guidance/refinement-policy.ts` (automatic offer policy and explicit resume step). `GuidanceProvider` now takes the server-resolved `audience` (from `classifyWorkspace`, never inferred from a route) and decides automatic offers through the policy: cashiers, unresolved audiences, active operations, open activation guides, already offered or completed tutorials receive no unsolicited offer. Missing audience fails closed. `setOperationalBusy` is exposed on the guidance context for operational surfaces. | `lib/guidance/refinement-policy.test.ts` (19), `components/guidance/guidance.test.tsx` (new cashier and unavailable cases), web unit suite 3395 passed | implemented and tested |
| HFR-08C | Customer QR page no longer offers "Replace QR" (manual revoke) or a manual "Renew QR" while the code is valid. Automatic renewal, expiry, the server revoke action and ledger links are unchanged. After a code lapses, one recovery "Renew QR" button remains so the expiry message stays truthful. | `customer-qr-display.test.tsx` rewritten (6 pass); no e2e references to the removed controls | implemented and tested |

## Reconciled, deliberately not integrated (no unwired code added)

| Package | Finding against `main` | Decision |
|---|---|---|
| HFR-02 badges (terms, recognition, physical award) | The badge engine (`tentaship-badges/`: rules, qualification adapter, award service with locks and revocation, flag and gate) already exists and is closed-registry. Supplied terms/recognition policies are adapter contracts with no persistence. The million-point milestone conflicts with the existing rule threshold maximum. Terms are a draft, not effective. | Not integrated. Needs Owner decision on thresholds and legal publication through the existing legal-versioning authority. |
| HFR-03 Tentashuffle | `shuffle-discovery/` (discovery service, ranking, analytics, flag) exists and is organic and non-prize. The supplied engine duplicates ranking; atomic exposure reservation needs a schema decision. | Not integrated. Existing ranking kept. Sponsorship stays disabled pending approval. |
| HFR-04 Drops | `drops/` is the synthetic, admin-only, payment-free TDP-02 harness. Supplied claim orchestration needs a real runtime and atomic allocation against the authoritative ledger. | Not integrated. Harness stays isolated. Real runtime requires separate review. |
| HFR-05 continuity / reconciliation | Customer auth, sessions, recovery and memberships exist. Supplied code is store contracts only; account switching and reconciliation need new tables, MFA-operator flows and Owner legal terms. Automatic balance merge is forbidden. | Not integrated. Requires its own authorized block with a migration. |
| HFR-06 B2B | Network routes (catalogue, discover, business, inquiries) and `B2bDiscoveryService` exist. Supplied helpers are presentation only. | Not integrated. No new routes invented. |
| HFR-07 communications routing | `communications/` (delivery gate, campaign preview, segments) and the notification stack exist and already enforce consent, preview and gating. The supplied router would be a second decision point. | Not integrated. Candidate rules kept as a checklist for a later adapter into `delivery-gate.ts`. |
| HFR-08 QR (B, D to F) | Existing: customer lookup service with exact phone match, miss throttle, per-staff and per-business caps and audit. Progressive prefix lookup (seven digits, five results, 300 ms debounce) needs an indexed prefix query, opaque handles and Owner/security review of the limits. Single canonical business enrollment QR needs an audit of signed branch claims and uniqueness constraints before any migration. | Blocked on Owner/security review. Not started. |
| HFR-10 Community | Customer posts, social controls, moderation, interactions and the exact-string controls exist and are off by default (none enabled in `wrangler.toml`). Direct publication stays off. `community-point-*` services exist and need an inventory against "no engagement rewards" before any activation. | Not integrated. No flag changed. |

## Report gaps (item 7)

| Item | Result |
|---|---|
| PR 1037 and staging flags | PR 1037 merged. The TCSA flags are in `[env.staging.vars]`; they take effect only when staging is redeployed (not yet done, per the Owner). |
| NGMP-09 orphan index | Re-issued as migration 0204 in PR 1038 (CI green, not applied to any shared database). |
| CI bottleneck | PR 1039 splits CI; longest job 19 min against about 33 min before. |
| Web source maps | 62,241 KiB exceeded Cloudflare's 60 MiB limit; uploading is disabled in `apps/web/wrangler.toml` (PR 1035, merged). |
| API 525 | `api.infini-cus.com` is in the unrelated INFINICUS zone; no repo reference; DNS untouched; Owner decision remains. |
| Branch deletion | None performed. |

## Not run in this block

Real-Postgres integration tests for the changed files (none touch the API), browser/PWA runs of the two web changes, baseline versus post-change mobile latency, bundle sizes, 320 to 1920 px, RTL and dark acceptance, and staging evidence. Hosted CI for this branch is the first run of the changed code.

## HFR-11-R02 implementation increment (Owner directive "Consolidated Implementation Continuation")

| Directive | Result | Status |
|---|---|---|
| 1 Badge terms | Consolidated governing draft in `docs/legal/tentaship/BADGE_TERMS_DRAFT_v1.0.md` (from HFR-02G). No threshold is invented or changed; the closed rule registry stays the only source. Not published, not loaded, never auto-accepted. | implemented (draft); Owner and legal approval pending |
| 2 Progressive recognition | Seven-digit minimum, five results, 300 ms debounce. This business's own active members only (no platform-wide directory). Masked phone, first name, signed 2-minute handle bound to staff user and business; resolve re-verifies the active membership. Keyed prefix hash in audit, 60 searches per 5 minutes per staff user (429 afterwards). Migration 0205 (`text_pattern_ops` index, additive, NOT applied to any shared database). Routes `lookup-candidates` and `resolve-candidate` on the cashier allow-list (API and web conformance tests updated). A global non-member lookup needs a customer-proof mechanism (for example an OTP: a paid service) and stays blocked on that decision. | implemented, tested (local) |
| 3 Business QR and branch attribution | Verified in the existing design: memberships are business-level (unique customer and business); the branch is attribution metadata from the signed per-branch QR claim. One merged printed code would lose verified branch attribution, so issuance is unchanged. | verified existing |
| 4 Credential renewal | Existing integration tests prove renewal never changes identity, memberships, rewards or ledgers. The valid-state "Renew QR" and "Replace QR" were removed in the first increment. | verified existing |
| 5 Cashier simplification | Cashier role holds only `business:view`, `branches:view`, `loyalty:serve`; branches redirect, empty loyalty subnav and the exact allow-list exclude marketing, sharing and invitations. | verified existing |
| 6 Operational-busy controls | Ref-counted busy context. The QR camera scanner, the staff QR menu (pending, lookup or result) and every dialog report busy; automatic guidance offers are held until all close. | implemented, tested (local) |
| 7 Community posts | `COMMUNITY_CUSTOMER_POSTS_ENABLED = "true"` in `[env.staging.vars]` only. Moderation queue unchanged; direct publication and interactions stay off; production untouched. Takes effect only when staging is redeployed (not done). Engagement-reward inventory DONE: the only earning source is `survey_completion`; the award service has two entry points (survey completion, membership re-evaluation); post, interaction, feed and moderation code never imports the point services (guard test `community-no-engagement-rewards.test.ts`). | implemented (staging config), tested (local); not deployed |
| 8 HFR-03, 04, 05, 06, 07 | Unchanged from the table above: no duplicate engines. HFR-05 and HFR-04 runtime need schema and Owner decisions; HFR-07 candidate rules checklist not yet folded into `delivery-gate.ts`. | NOT STARTED / blocked as noted |

Evidence (local): API unit 457 files, 6171 tests passed; web 414 files, 3404 tests passed; web and API `tsc` and `eslint --quiet` clean; real-Postgres integration (prefix lookup 4, QR rotation 9, community customer posts 6) passed on a disposable database migrated through 0205.
Not run: browser/PWA acceptance of the suggestions field, RTL/dark/320-1920 px, performance regression, hosted CI on this head. The four message locales (en, es, fr, ar) carry no new strings: suggestions reuse `lookupThrottled`, `unavailable` and `findCustomer`. HFR-11 is NOT complete.

## HFR-11-R03 (Owner: "Consolidated Remaining Implementation and Acceptance")

| Item | Finding and action | Status |
|---|---|---|
| 1 Community Points | The `community-point-*` services are PLATFORM-issued: rules are written by platform roles (`business_id` null on rules), a single customer account holds the balance, and no business funds the award. That is the withdrawn Network Points model. Action: new issuance (`evaluateSurveyCompletion`), execution of pending awards (`reevaluatePendingMembership`) and positive admin adjustments are closed unless `COMMUNITY_POINT_ISSUANCE_ENABLED` is exactly `"true"` (absent everywhere, registered in the configuration registry). Nothing is deleted: accounts, balances, ledger rows, pending decisions, reversals and negative reconciliation stay available. Business loyalty points and merchant-funded incentives use a different ledger and are untouched. Behavioural tests: closed control, no database access while closed, pending decisions untouched, positive refused and negative allowed; existing real-Postgres ledger tests now open the control explicitly and pass. Open question for the Owner: the survey UI may still describe point rewards to customers (not changed here). | implemented, tested (local); CI pending; not deployed |
| 2 HFR-03 Tentashuffle | Exposure rows are insert-only impressions (`discovery_exposures`), so no inventory contention exists for organic discovery; atomic reservation matters only for capped sponsorship, which stays disabled. No confirmed functional gap without sponsorship. | verified existing; sponsorship blocked on approved ratios |
| 2 HFR-04 Drops | Archive guidance: cross-service sources without an approved atomic reservation protocol must FAIL CLOSED. No such protocol is approved, so the real runtime is not built and the synthetic harness stays isolated. | BLOCKED (protocol and Owner approval) |
| 2 HFR-05 Continuity | Needs new tables (migration), MFA-operator flow and Owner legal terms; automatic balance merge is forbidden. A schema change on shared databases is a destructive-migration-class decision. | BLOCKED (Owner migration and legal decision) |
| 2 HFR-06 B2B | All 25 constructions of the commercial contacts, activities and network services pass the flag-driven `respectBlocks`; commercial opt-in is enforced on commercial discovery (`requireCommercialOptIn`). No gap found. | verified existing |
| 2 HFR-07 Communications | The delivery gate already enforces membership, per-channel consent, suppression, frequency, plan, channel and volume, with tests for each. The archive router would be a second decision point. No gap found. | verified existing |
| 4 Cashier lookup browser acceptance | Real Chromium, desktop and mobile, English and Arabic, Day and Night, 320 px with a very long name: 12 of 12 passed (`e2e/components/candidates.spec.ts`, wired into `pnpm test:components`). The full cashier page was not driven end to end. | tested (component, local) |

